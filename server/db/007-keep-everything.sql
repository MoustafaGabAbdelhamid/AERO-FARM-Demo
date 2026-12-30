-- The app deletes nothing that people made: farms are archived, people and sensor boxes switched off, requests
-- cancelled. Who did what is remembered. A corrected crop counts at once, and it can be undone.

-- 1. Nothing is deleted ----------------------------------------------------------------------------------------
drop policy farms_admin_delete on public.farms;
drop policy parcels_admin_delete on public.parcels;
drop policy devices_admin_delete on public.devices;
revoke delete on public.farms, public.parcels, public.devices, public.inspections, public.report_requests, public.profiles from person;
drop function public.admin_delete_farm_step(uuid);
drop function public.admin_delete_request(uuid);
drop function public.admin_cancel_request(uuid);
drop function public.admin_update_request(uuid, smallint);

alter table public.report_requests add column closed_at timestamptz;
alter table public.report_requests add column closed_by uuid references public.profiles (id) on delete set null;
drop index public.report_requests_one_open;
create unique index report_requests_one_open on public.report_requests (parcel_id, inspector_id, pixel_x, pixel_y) nulls not distinct where status in ('waiting', 'pending', 'rejected');

create or replace function public.admin_request_reports(p_inspector uuid, p_squares jsonb) returns integer
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_count integer;
begin
  if not (select private.is_admin()) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_inspector and role = 'inspector' and is_active) then raise exception 'not_an_inspector'; end if;
  if jsonb_typeof(p_squares) <> 'array' or jsonb_array_length(p_squares) = 0 then raise exception 'no_squares'; end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e where coalesce((e ->> 'photos')::integer, 0) not between 1 and 10) then raise exception 'bad_photo_count'; end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e where not private.person_can_see_parcel(p_inspector, (e ->> 'parcel')::uuid)) then raise exception 'no_access'; end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e
             where not exists (select 1 from public.parcel_pixels x where x.parcel_id = (e ->> 'parcel')::uuid and x.pixel_x = (e ->> 'x')::integer and x.pixel_y = (e ->> 'y')::integer))
    then raise exception 'no_square'; end if;
  insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by, pixel_x, pixel_y)
  select distinct on (s.parcel, s.x, s.y) s.parcel, p_inspector, s.photos, (select private.person()), s.x, s.y
  from (select (e ->> 'parcel')::uuid as parcel, (e ->> 'x')::integer as x, (e ->> 'y')::integer as y, (e ->> 'photos')::smallint as photos from jsonb_array_elements(p_squares) e) s
  on conflict (parcel_id, inspector_id, pixel_x, pixel_y) where status in ('waiting', 'pending', 'rejected') do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- An archived farm: a person of it can't see it (private.my_parcels), and it isn't a place to send somebody.
create or replace function private.person_can_see_parcel(p_profile uuid, p_parcel uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (
    select 1 from public.parcels pa
    join public.farms f on f.id = pa.farm_id and f.archived_at is null
    join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
    join public.profiles p on p.id = a.profile_id and p.is_active
    where pa.id = p_parcel and a.profile_id = p_profile);
$$;

-- 2. Who did what ----------------------------------------------------------------------------------------------
create table public.activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  who uuid references public.profiles (id) on delete set null,
  what text not null,
  farm_id uuid references public.farms (id) on delete set null,
  parcel_id uuid references public.parcels (id) on delete set null,
  person_id uuid references public.profiles (id) on delete set null,
  details jsonb not null default '{}'
);
create index on public.activity (at desc);
create index on public.activity (farm_id, at desc);
create index on public.activity (person_id, at desc);
alter table public.activity enable row level security;
grant select on public.activity to person;
create policy activity_read on public.activity for select to person using ((select private.is_admin()));

-- 3. Crops -------------------------------------------------------------------------------------------------------
create table public.crop_changes (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  from_crop smallint references public.crops (id),
  to_crop smallint references public.crops (id),
  report_id uuid references public.inspections (id) on delete set null, -- the report that led to it
  made_by uuid references public.profiles (id) on delete set null,
  made_at timestamptz not null default now(),
  undone_by uuid references public.profiles (id) on delete set null,
  undone_at timestamptz
);
create index on public.crop_changes (parcel_id, made_at desc);
alter table public.crop_changes enable row level security;
grant select on public.crop_changes to person;
create policy crop_changes_read on public.crop_changes for select to person using ((select private.is_admin()));

-- Works out the parcel's newest result again from the saved picture. False: the picture's values are gone, so
-- the new crop counts from the next picture.
create function private.work_out_again(p_parcel uuid) returns boolean
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_run uuid;
begin
  select c.run_id into v_run from private.current_weeks c
  where c.parcel_id = p_parcel and c.source = 'ndvi_rule' and exists (select 1 from private.model_inputs i where i.run_id = c.run_id and i.parcel_id = p_parcel);
  if v_run is null then return false; end if;
  delete from public.pixel_results where run_id = v_run and parcel_id = p_parcel;
  delete from public.parcel_status where run_id = v_run and parcel_id = p_parcel;
  perform private.model_double(v_run, array[p_parcel]);
  perform private.follow_alerts(array[p_parcel]);
  return true;
end;
$$;

-- Changes the recorded crop. Answers whether the newest result follows at once.
create function private.change_crop(p_parcel uuid, p_crop smallint, p_report uuid, p_who uuid) returns boolean
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_from smallint;
begin
  select crop_id into v_from from public.parcels where id = p_parcel for update;
  if v_from is not distinct from p_crop then return true; end if;
  update public.parcels set crop_id = p_crop where id = p_parcel;
  insert into public.crop_changes (parcel_id, from_crop, to_crop, report_id, made_by) values (p_parcel, v_from, p_crop, p_report, p_who);
  return private.work_out_again(p_parcel);
end;
$$;

-- 4. Suggestions of moderators --------------------------------------------------------------------------------------
create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  made_by uuid not null references public.profiles (id) on delete cascade,
  made_at timestamptz not null default now(),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  squares jsonb not null check (jsonb_typeof(squares) = 'array' and jsonb_array_length(squares) between 1 and 50), -- [{ x, y }]
  state text not null default 'waiting' check (state in ('waiting', 'accepted', 'declined')),
  answer text,
  answered_by uuid references public.profiles (id) on delete set null,
  answered_at timestamptz,
  check (state <> 'declined' or length(btrim(coalesce(answer, ''))) > 0)
);
create index on public.suggestions (state, made_at desc);
alter table public.suggestions enable row level security;
grant select, insert on public.suggestions to person;
create policy suggestions_read on public.suggestions for select to person
  using ((select private.is_admin()) or (made_by = (select private.person()) and (select private.my_role()) = 'moderator'));
create policy suggestions_make on public.suggestions for insert to person
  with check ((select private.my_role()) = 'moderator' and made_by = (select private.person()) and state = 'waiting' and answer is null and parcel_id in (select private.my_parcels()));

-- 5. People: own passwords, language, the first page -----------------------------------------------------------------
alter table public.profiles add column must_choose_password boolean not null default false;
alter table public.profiles add column seen_welcome boolean not null default false;
-- Until the own password is chosen, a person sees nothing.
create or replace function private.my_role() returns public.app_role
    language sql stable security definer
    set search_path to ''
    as $$ select p.role from public.profiles p where p.id = (select private.person()) and p.is_active and not p.must_choose_password $$;
create or replace function private.my_parcels() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select pa.id
  from public.parcels pa
  join public.farms f on f.id = pa.farm_id
  where (select private.is_admin())
     or (f.archived_at is null and (select private.my_role()) is not null and exists (
          select 1 from public.assignments a
          where a.farm_id = pa.farm_id and a.profile_id = (select private.person()) and (a.parcel_id is null or a.parcel_id = pa.id)));
$$;
create or replace function private.my_farms() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select f.id
  from public.farms f
  where (select private.is_admin())
     or (f.archived_at is null and (select private.my_role()) is not null and exists (
          select 1 from public.assignments a where a.profile_id = (select private.person()) and a.farm_id = f.id));
$$;
create or replace function private.is_admin() returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select coalesce((select private.my_role()) = 'admin', false) $$;

-- 6. A report sent twice counts once --------------------------------------------------------------------------------
alter table public.inspections add column number uuid unique; -- made on the phone, the same for every try
alter table public.inspections add column received_at timestamptz not null default now();
update public.inspections set received_at = created_at;
drop function public.submit_report(uuid, double precision, double precision, real, smallint, smallint, text, text[]);
create function public.submit_report(p_request uuid, p_number uuid, p_lat double precision, p_lng double precision, p_accuracy_m real, p_crop smallint, p_second_crop smallint,
                                     p_note text, p_photos text[], p_made_at timestamptz default now()) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := (select private.person());
  v_req public.report_requests;
  v_id uuid;
begin
  if (select private.my_role()) is distinct from 'inspector' then raise exception 'not allowed' using errcode = '42501'; end if;
  select id into v_id from public.inspections where number = p_number and inspector_id = v_uid;
  if found then return v_id; end if; -- the answer was lost, not the report
  select * into v_req from public.report_requests where id = p_request and inspector_id = v_uid for update;
  if not found or not private.can_see_parcel(v_req.parcel_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_req.status = 'cancelled' then raise exception 'cancelled'; end if;
  if v_req.status not in ('waiting', 'rejected') then raise exception 'already_sent'; end if;
  if coalesce(cardinality(p_photos), 0) <> v_req.photos_needed then raise exception 'wrong_photo_count'; end if;
  if exists (select 1 from unnest(p_photos) as x(path) where not exists (select 1 from private.files f where f.path = x.path and f.owner_id = v_uid)
             or exists (select 1 from public.inspection_photos ip where ip.photo_path = x.path)) then raise exception 'bad_photo'; end if;
  if p_accuracy_m is null or p_accuracy_m < 0 then raise exception 'bad_location'; end if;
  insert into public.inspections (parcel_id, inspector_id, request_id, number, location, gps_accuracy_m, photo_date, crop_id, second_crop_id, is_mixed_parcel, note)
  values (v_req.parcel_id, v_uid, v_req.id, p_number, extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326), round(p_accuracy_m::numeric, 1),
          least(p_made_at, now()), p_crop, p_second_crop, p_second_crop is not null, nullif(btrim(p_note), ''))
  returning id into v_id;
  insert into public.inspection_photos (inspection_id, photo_path, position) select v_id, x.path, x.n from unnest(p_photos) with ordinality as x(path, n);
  update public.report_requests set status = 'pending' where id = v_req.id;
  return v_id;
end;
$$;

drop view public.inspection_list;
create view public.inspection_list with (security_invoker = 'true') as
  select i.id, i.request_id, i.parcel_id, pa.name as parcel_name, pa.name_en as parcel_name_en, pa.farm_id, f.name as farm_name, f.name_en as farm_name_en,
         i.inspector_id, private.name_of(i.inspector_id) as inspector_name, private.name_en_of(i.inspector_id) as inspector_name_en,
         i.photo_date, i.gps_accuracy_m, i.distance_to_parcel_m, extensions.st_y(i.location) as lat, extensions.st_x(i.location) as lng,
         i.crop_id, i.second_crop_id, i.is_mixed_parcel, i.note, i.review, i.review_note, i.reviewed_by, i.reviewed_at, i.received_at, i.created_at,
         array(select ip.photo_path from public.inspection_photos ip where ip.inspection_id = i.id order by ip."position") as photo_paths,
         rq.pixel_x is not null as for_square
  from public.inspections i
  join public.parcels pa on pa.id = i.parcel_id
  join public.farms f on f.id = pa.farm_id
  left join public.report_requests rq on rq.id = i.request_id;
grant select on public.inspection_list to person;
drop view public.report_request_list;
create view public.report_request_list with (security_invoker = 'true') as
  select r.id, r.parcel_id, pa.name as parcel_name, pa.name_en as parcel_name_en, pa.farm_id, f.name as farm_name, f.name_en as farm_name_en,
         r.inspector_id, private.name_of(r.inspector_id) as inspector_name, private.name_en_of(r.inspector_id) as inspector_name_en,
         r.photos_needed, r.status, r.requested_at, r.closed_at, last.id as last_report_id, last.review_note as last_review_note, last.created_at as last_sent_at,
         case when r.pixel_x is not null then extensions.st_asgeojson(extensions.st_transform(extensions.st_intersection(
           extensions.st_transform(pa.boundary, pa.utm_epsg), extensions.st_makeenvelope(r.pixel_x - 5, r.pixel_y - 5, r.pixel_x + 5, r.pixel_y + 5, pa.utm_epsg)), 4326), 7)::json end as square,
         r.pixel_x, r.pixel_y
  from public.report_requests r
  join public.parcels pa on pa.id = r.parcel_id
  join public.farms f on f.id = pa.farm_id
  left join lateral (select i.id, i.review_note, i.created_at from public.inspections i where i.request_id = r.id order by i.created_at desc limit 1) last on true;
grant select on public.report_request_list to person;

-- 7. The numbers of the owners, only while a request is open -------------------------------------------------------------
create function public.request_owners(p_request uuid) returns table (name text, name_en text, phone text)
    language sql stable security definer
    set search_path to ''
    as $$
  select distinct pr.full_name, pr.name_en, pr.phone
  from public.report_requests r
  join public.parcels pa on pa.id = r.parcel_id
  join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  where r.id = p_request and r.status in ('waiting', 'pending', 'rejected')
    and r.inspector_id = (select private.person()) and (select private.my_role()) = 'inspector' and private.can_see_parcel(r.parcel_id)
  order by 1;
$$;

-- What each owner did about the newest alert, for moderators and the admin.
create function public.owner_actions(p_parcel uuid) returns table (name text, name_en text, since timestamptz, done_at timestamptz, better_at timestamptz)
    language sql stable security definer
    set search_path to ''
    as $$
  select pr.full_name, pr.name_en, al.created_at, al.read_at, al.better_at
  from public.parcels pa
  join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  left join lateral (select * from public.alerts x where x.owner_id = pr.id and x.parcel_id = pa.id order by x.created_at desc limit 1) al on true
  where pa.id = p_parcel and (select private.reads_results()) and private.can_see_parcel(p_parcel)
  order by 1;
$$;

-- 8. Pictures for farms with a parcel that is too small, and for farms on both sides of a map zone border ---------------------
drop function public.sat_squares(uuid);
create function public.sat_squares(p_farm uuid) returns json
    language sql stable security definer
    set search_path to ''
    as $$
  with mine as (
    select p.id, p.utm_epsg, row_number() over (order by p.id) - 1 as n
    from public.parcels p
    where p.farm_id = p_farm and exists (select 1 from public.parcel_pixels x where x.parcel_id = p.id)
  )
  select json_build_object(
    'parcels', (select json_agg(json_build_object('id', id, 'zone', utm_epsg) order by n) from mine),
    'squares', (select json_agg(json_build_array(m.n, x.pixel_x, x.pixel_y) order by m.n, x.pixel_x, x.pixel_y) from mine m join public.parcel_pixels x on x.parcel_id = m.id));
$$;

-- As before, but a very small shape is no longer taken for a broken one: its area only rounds to 0.
CREATE OR REPLACE FUNCTION public.admin_import_farm(p_governorate smallint, p_farm_name text, p_kml_path text, p_parcels jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_farm uuid;
  v_ids uuid[];
  v_bad text;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(trim(p_farm_name), '') = '' then
    raise exception 'Farm name is empty' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_parcels) <> 'array' or jsonb_array_length(p_parcels) = 0 then
    raise exception 'No parcels' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(p_parcels) > 300 then
    raise exception 'Too many parcels (most 300)' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.farms f where f.governorate_id = p_governorate and f.name = trim(p_farm_name)) then
    raise exception 'A farm with this name already exists' using errcode = 'unique_violation';
  end if;

  insert into public.farms (governorate_id, name, kml_path, created_by)
  values (p_governorate, trim(p_farm_name), p_kml_path, (select private.person()))
  returning id into v_farm;

  with src as (
    select trim(e ->> 'name') as name,
           nullif(e ->> 'crop_id', '')::smallint as crop_id,
           extensions.st_multi(extensions.st_collectionextract(extensions.st_makevalid(
             extensions.st_force2d(extensions.st_setsrid(extensions.st_geomfromgeojson(e -> 'geometry'), 4326))
           ), 3)) as geom
    from jsonb_array_elements(p_parcels) as e
  ),
  ins as (
    insert into public.parcels (farm_id, name, crop_id, boundary)
    select v_farm, s.name, s.crop_id, s.geom::extensions.geometry(MultiPolygon, 4326)
    from src s
    returning id
  )
  select array_agg(id) into v_ids from ins;

  -- Sanity: no empty shape, and nothing huge (a wrong file in degrees/metres mix-up).
  select p.name into v_bad
  from public.parcels p
  where p.farm_id = v_farm and (coalesce(extensions.st_area(p.boundary), 0) <= 0 or p.area_feddan > 5000)
  limit 1;
  if v_bad is not null then
    raise exception 'Parcel "%" has no usable shape or is too big', v_bad using errcode = 'check_violation';
  end if;

  return jsonb_build_object('farm', v_farm, 'parcels', to_jsonb(v_ids));
end;
$$;

-- As before, but a parcel without a single square no longer keeps the others waiting.
CREATE OR REPLACE FUNCTION public.sat_finish(p_farm uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_new integer;
  v_last uuid;
  v_picture date;
begin
  delete from private.sat_bands b using public.weekly_runs r where r.id = b.run_id and r.farm_id = p_farm;
  -- A hidden week that never got its results is dropped.
  delete from public.weekly_runs r
  where r.farm_id = p_farm and not r.is_published
    and (select count(*) from public.parcel_status s where s.run_id = r.id and s.horizon = 'now')
        < (select count(*) from public.parcels p where p.farm_id = p_farm
             and exists (select 1 from public.parcel_pixels x where x.parcel_id = p.id));
  select count(*) into v_new from public.weekly_runs where farm_id = p_farm and not is_published;
  if v_new = 0 then
    return 0;
  end if;

  -- Old made-up weeks go, and older pictures of the same weeks. The model's own results stay.
  delete from public.weekly_runs r
  where r.is_published and r.source <> 'model'
    and exists (select 1 from public.parcel_status s join public.parcels p on p.id = s.parcel_id
                where s.run_id = r.id and p.farm_id = p_farm)
    and (r.source = 'mock'
         or r.week_start in (select n.week_start from public.weekly_runs n where n.farm_id = p_farm and not n.is_published));
  update public.weekly_runs set is_published = true where farm_id = p_farm and not is_published;

  select r.id, r.picture_date into v_last, v_picture
  from public.weekly_runs r where r.farm_id = p_farm order by r.week_start desc limit 1;
  perform private.make_parcel_alerts(v_last, array(select id from public.parcels where farm_id = p_farm));

  -- Inputs are big and the app never shows them: keep only what the next pictures compare with.
  delete from private.model_inputs i using public.weekly_runs r
  where r.id = i.run_id and r.farm_id = p_farm and r.picture_date < v_picture - 24;
  return v_new;
end;
$$;

grant execute on function public.submit_report(uuid, uuid, double precision, double precision, real, smallint, smallint, text, text[], timestamptz), public.request_owners(uuid), public.owner_actions(uuid) to person;
