-- Inspector report requests.
--  1. report_requests: the admin asks an inspector for a report on a parcel, with how many photos.
--     Its status: waiting (nothing sent) -> pending (sent) -> approved | rejected (redo -> pending).
--  2. inspections become reports: one per sending, tied to a request, with the crop seen (from the
--     crop list), a second crop when two are planted, a note, and the admin's review.
--  3. inspection_photos: a report's photos (as many as the request asked for).
--  4. The location rule: inside the parcel or within 30 m of its edge (app check and save check).
--  5. All writes go through functions that check who is calling; the tables are read-only to users.

-- 1. Requests ----------------------------------------------------------------------------------

create type public.request_status as enum ('waiting', 'pending', 'approved', 'rejected');
create type public.report_review as enum ('approved', 'rejected');

create table public.report_requests (
  id            uuid primary key default gen_random_uuid(),
  parcel_id     uuid not null references public.parcels (id) on delete cascade,
  inspector_id  uuid not null references public.profiles (id) on delete cascade,
  photos_needed smallint not null check (photos_needed between 1 and 10),
  status        public.request_status not null default 'waiting',
  requested_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  requested_at  timestamptz not null default now()
);
comment on table public.report_requests is 'The admin asks an inspector for a report on one parcel, with a number of photos.';

create index report_requests_inspector_idx on public.report_requests (inspector_id);
create index report_requests_parcel_idx on public.report_requests (parcel_id);
create index report_requests_requested_by_idx on public.report_requests (requested_by);
-- One open request per parcel and inspector; once approved, a new one may be made.
create unique index report_requests_one_open on public.report_requests (parcel_id, inspector_id)
  where status <> 'approved';

alter table public.report_requests enable row level security;

create policy report_requests_read on public.report_requests
  for select to authenticated
  using (
    (select private.is_admin())
    or (inspector_id = (select auth.uid()) and (select private.my_role()) is not null)
    or ((select private.my_role()) = 'moderator' and private.can_see_parcel(parcel_id))
  );

revoke all on public.report_requests from public, anon, authenticated;
grant select on public.report_requests to authenticated;

-- 2. Reports -----------------------------------------------------------------------------------

alter table public.inspections
  add column request_id     uuid references public.report_requests (id) on delete cascade,
  add column crop_id        smallint references public.crops (id),
  add column second_crop_id smallint references public.crops (id),
  add column review         public.report_review,
  add column review_note    text check (char_length(review_note) <= 300);

alter table public.inspections
  add constraint inspections_second_crop_check
    check (second_crop_id is null or (is_mixed_parcel and crop_id is not null and second_crop_id <> crop_id)),
  add constraint inspections_note_length check (char_length(note) <= 500);

create index inspections_request_idx on public.inspections (request_id);
create index inspections_crop_idx on public.inspections (crop_id);
create index inspections_second_crop_idx on public.inspections (second_crop_id);

-- "Checked" becomes a review; old checked reports count as approved.
alter table public.inspections rename column verified_by to reviewed_by;
alter table public.inspections rename column verified_at to reviewed_at;
drop trigger inspections_stamp_verification on public.inspections;
drop function private.inspections_stamp_verification();
update public.inspections set review = 'approved' where reviewed_at is not null;

-- 3. Photos ------------------------------------------------------------------------------------

create table public.inspection_photos (
  id            uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections (id) on delete cascade,
  photo_path    text not null unique,
  position      smallint not null check (position between 1 and 10),
  created_at    timestamptz not null default now(),
  unique (inspection_id, position)
);
comment on table public.inspection_photos is 'The photos of a report, in the private inspection-photos bucket.';

insert into public.inspection_photos (inspection_id, photo_path, position)
select id, photo_path, 1 from public.inspections;

alter table public.inspection_photos enable row level security;

-- Whoever may read the report may read its photos list (the inspections rules decide).
create policy inspection_photos_read on public.inspection_photos
  for select to authenticated
  using (exists (select 1 from public.inspections i where i.id = inspection_id));

revoke all on public.inspection_photos from public, anon, authenticated;
grant select on public.inspection_photos to authenticated;

-- Moderators may open the photos of reports on parcels they follow.
drop policy inspection_photos_read on storage.objects;
create policy inspection_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'inspection-photos'
    and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.my_role()) is not null)
      or (select private.is_admin())
      or (
        (select private.my_role()) = 'moderator'
        and exists (
          select 1
          from public.inspection_photos ip
          join public.inspections i on i.id = ip.inspection_id
          where ip.photo_path = objects.name and private.can_see_parcel(i.parcel_id)
        )
      )
    )
  );

-- Reports are written only through the functions below.
drop policy inspections_insert on public.inspections;
drop policy inspections_admin_update on public.inspections;
revoke insert, update on public.inspections from authenticated;

-- The old view uses the columns removed below.
drop view public.inspection_list;

alter table public.inspections
  drop column photo_path,
  drop column condition,
  drop column stress_report,
  drop column crop_label_raw;

-- 4. The location rule: inside, or within 30 m of the edge -------------------------------------

create or replace function private.inspections_check_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_distance real;
begin
  -- Check permission FIRST, so nobody can use the error messages to map
  -- parcels they are not allowed to see. (No user id = server / SQL editor.)
  if (select auth.uid()) is not null
     and not (select private.is_admin())
     and not ((select private.my_role()) = 'inspector' and private.can_see_parcel(new.parcel_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if new.photo_date > now() + interval '1 day' then
    raise exception 'Photo date is in the future' using errcode = 'check_violation';
  end if;

  select extensions.st_distance(new.location::extensions.geography, p.boundary::extensions.geography)
    into v_distance
  from public.parcels p
  where p.id = new.parcel_id;

  if v_distance is null then
    raise exception 'Parcel % not found', new.parcel_id;
  end if;

  if v_distance > 30 then
    raise exception 'too_far' using errcode = 'check_violation',
      detail = format('%s m outside the parcel (allowed: 30 m)', round(v_distance::numeric, 1));
  end if;

  new.distance_to_parcel_m := v_distance;
  if tg_op = 'INSERT' then
    select p.role into new.collector_role from public.profiles p where p.id = new.inspector_id;
  end if;
  return new;
end;
$$;

create or replace function public.check_inspection_spot(
  p_parcel uuid, p_lat double precision, p_lng double precision, p_accuracy_m real
)
returns table (distance_m real, allowed_m real, ok boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.dist::real, 30::real, d.dist <= 30
  from (
    select extensions.st_distance(
             extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
             p.boundary::extensions.geography) as dist
    from public.parcels p
    where p.id = p_parcel
  ) d;
$$;

-- 5. Functions ---------------------------------------------------------------------------------

-- Can this person (not the caller) see this parcel? Same rule as private.can_see_parcel.
create or replace function private.person_can_see_parcel(p_profile uuid, p_parcel uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.parcels pa
    join public.assignments a on a.farm_id = pa.farm_id
    join public.profiles p on p.id = a.profile_id and p.is_active
    where pa.id = p_parcel
      and a.profile_id = p_profile
      and (a.parcel_id is null or a.parcel_id = pa.id)
  );
$$;

-- Admin: ask an inspector for reports on one or more parcels. Parcels that already have an open
-- request for him are skipped. Returns how many requests were made.
create or replace function public.admin_request_reports(p_inspector uuid, p_parcels uuid[], p_photos smallint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_inspector and role = 'inspector' and is_active) then
    raise exception 'not_an_inspector' using errcode = 'P0001';
  end if;
  if p_photos is null or p_photos not between 1 and 10 then
    raise exception 'bad_photo_count' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_parcels), 0) = 0 or cardinality(p_parcels) > 500 then
    raise exception 'no_parcels' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(p_parcels) as x(id) where not private.person_can_see_parcel(p_inspector, x.id)) then
    raise exception 'no_access' using errcode = 'P0001';
  end if;

  insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by)
  select distinct x.id, p_inspector, p_photos, (select auth.uid())
  from unnest(p_parcels) as x(id)
  on conflict (parcel_id, inspector_id) where status <> 'approved' do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Admin: change how many photos a request needs, while nothing has been sent for it.
create or replace function public.admin_update_request(p_request uuid, p_photos smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_photos is null or p_photos not between 1 and 10 then
    raise exception 'bad_photo_count' using errcode = 'P0001';
  end if;
  update public.report_requests set photos_needed = p_photos where id = p_request and status = 'waiting';
  if not found then
    raise exception 'cannot_change' using errcode = 'P0001';
  end if;
end;
$$;

-- Admin: cancel a request nothing has been sent for yet.
create or replace function public.admin_cancel_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.report_requests where id = p_request and status = 'waiting';
  if not found then
    raise exception 'cannot_cancel' using errcode = 'P0001';
  end if;
end;
$$;

-- Inspector: send the report for a request (first time, or again after a rejection).
-- The photos must already be uploaded to his own folder; the location must be within 30 m.
create or replace function public.submit_report(
  p_request uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m real,
  p_crop smallint,
  p_second_crop smallint,
  p_note text,
  p_photos text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req public.report_requests;
  v_id uuid;
begin
  if (select private.my_role()) is distinct from 'inspector' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_req from public.report_requests where id = p_request and inspector_id = v_uid for update;
  if not found or not private.can_see_parcel(v_req.parcel_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_req.status not in ('waiting', 'rejected') then
    raise exception 'already_sent' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_photos), 0) <> v_req.photos_needed then
    raise exception 'wrong_photo_count' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(p_photos) as x(path)
    where split_part(x.path, '/', 1) <> v_uid::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'inspection-photos' and o.name = x.path)
  ) then
    raise exception 'bad_photo' using errcode = 'P0001';
  end if;
  if p_accuracy_m is null or p_accuracy_m < 0 then
    raise exception 'bad_location' using errcode = 'P0001';
  end if;

  insert into public.inspections
    (parcel_id, inspector_id, request_id, location, gps_accuracy_m, photo_date,
     crop_id, second_crop_id, is_mixed_parcel, note)
  values
    (v_req.parcel_id, v_uid, v_req.id,
     extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326), round(p_accuracy_m::numeric, 1), now(),
     p_crop, p_second_crop, p_second_crop is not null, nullif(btrim(p_note), ''))
  returning id into v_id;

  insert into public.inspection_photos (inspection_id, photo_path, position)
  select v_id, x.path, x.n from unnest(p_photos) with ordinality as x(path, n);

  update public.report_requests set status = 'pending' where id = v_req.id;
  return v_id;
end;
$$;

-- Admin: approve or reject a sent report. A rejection may say why; the inspector then redoes it.
create or replace function public.admin_review_report(p_report uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request uuid;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.inspections
     set review = case when p_approve then 'approved' else 'rejected' end::public.report_review,
         review_note = case when p_approve then null else left(nullif(btrim(p_reason), ''), 300) end,
         reviewed_by = (select auth.uid()),
         reviewed_at = now()
   where id = p_report and review is null and request_id is not null
  returning request_id into v_request;
  if v_request is null then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  update public.report_requests
     set status = case when p_approve then 'approved' else 'rejected' end::public.request_status
   where id = v_request;
end;
$$;

revoke all on function private.person_can_see_parcel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_request_reports(uuid, uuid[], smallint) from public, anon;
revoke all on function public.admin_update_request(uuid, smallint) from public, anon;
revoke all on function public.admin_cancel_request(uuid) from public, anon;
revoke all on function public.submit_report(uuid, double precision, double precision, real, smallint, smallint, text, text[]) from public, anon;
revoke all on function public.admin_review_report(uuid, boolean, text) from public, anon;
grant execute on function public.admin_request_reports(uuid, uuid[], smallint) to authenticated;
grant execute on function public.admin_update_request(uuid, smallint) to authenticated;
grant execute on function public.admin_cancel_request(uuid) to authenticated;
grant execute on function public.submit_report(uuid, double precision, double precision, real, smallint, smallint, text, text[]) to authenticated;
grant execute on function public.admin_review_report(uuid, boolean, text) to authenticated;

-- 6. Views the app reads -----------------------------------------------------------------------

create view public.inspection_list
with (security_invoker = true)
as
select i.id, i.request_id, i.parcel_id, pa.name as parcel_name, pa.farm_id, f.name as farm_name,
       i.inspector_id, pr.full_name as inspector_name,
       i.photo_date, i.gps_accuracy_m, i.distance_to_parcel_m,
       extensions.st_y(i.location) as lat, extensions.st_x(i.location) as lng,
       i.crop_id, i.second_crop_id, pa.crop_id as recorded_crop_id, i.is_mixed_parcel, i.note,
       i.review, i.review_note, i.reviewed_by, i.reviewed_at, i.created_at,
       array(select ip.photo_path from public.inspection_photos ip where ip.inspection_id = i.id order by ip.position)
         as photo_paths
from public.inspections i
join public.parcels pa on pa.id = i.parcel_id
join public.farms f on f.id = pa.farm_id
left join public.profiles pr on pr.id = i.inspector_id;

revoke all on public.inspection_list from public, anon;
grant select on public.inspection_list to authenticated;

-- Each request with its parcel, inspector and latest report (and why it was rejected, if it was).
create view public.report_request_list
with (security_invoker = true)
as
select r.id, r.parcel_id, pa.name as parcel_name, pa.farm_id, f.name as farm_name,
       r.inspector_id, pr.full_name as inspector_name, r.photos_needed, r.status, r.requested_at,
       last.id as last_report_id, last.review_note as last_review_note, last.created_at as last_sent_at
from public.report_requests r
join public.parcels pa on pa.id = r.parcel_id
join public.farms f on f.id = pa.farm_id
left join public.profiles pr on pr.id = r.inspector_id
left join lateral (
  select i.id, i.review_note, i.created_at
  from public.inspections i
  where i.request_id = r.id
  order by i.created_at desc
  limit 1
) last on true;

revoke all on public.report_request_list from public, anon;
grant select on public.report_request_list to authenticated;
