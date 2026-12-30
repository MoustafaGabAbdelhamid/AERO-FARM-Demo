-- Work done without a signal arrives later: reports made hours or days ago, and changes that somebody else may
-- have made in the meantime.

-- 1. What the admin should know about a late report ---------------------------------------------------------------------------
alter table public.profiles add column off_at timestamptz;
create function private.profiles_note_off() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if new.is_active <> old.is_active then new.off_at := case when new.is_active then null else now() end; end if;
  return new;
end;
$$;
create trigger profiles_note_off before update of is_active on public.profiles for each row execute function private.profiles_note_off();
update public.profiles set off_at = now() where not is_active;

alter table public.inspections add column after_cancelling boolean not null default false;
alter table public.inspections add column after_switching_off boolean not null default false;
alter table public.inspections add column position_not_real boolean not null default false; -- the phone said that an app made the position up
drop view public.inspection_list;
create view public.inspection_list with (security_invoker = 'true') as
  select i.id, i.request_id, i.parcel_id, pa.name as parcel_name, pa.name_en as parcel_name_en, pa.farm_id, f.name as farm_name, f.name_en as farm_name_en,
         i.inspector_id, private.name_of(i.inspector_id) as inspector_name, private.name_en_of(i.inspector_id) as inspector_name_en,
         i.photo_date, i.gps_accuracy_m, i.distance_to_parcel_m, extensions.st_y(i.location) as lat, extensions.st_x(i.location) as lng,
         i.crop_id, i.second_crop_id, i.is_mixed_parcel, i.note, i.review, i.review_note, i.reviewed_by, i.reviewed_at, i.received_at, i.after_cancelling, i.after_switching_off, i.position_not_real, i.created_at,
         array(select ip.photo_path from public.inspection_photos ip where ip.inspection_id = i.id order by ip."position") as photo_paths,
         rq.pixel_x is not null as for_square
  from public.inspections i
  join public.parcels pa on pa.id = i.parcel_id
  join public.farms f on f.id = pa.farm_id
  left join public.report_requests rq on rq.id = i.request_id;
grant select on public.inspection_list to person;

CREATE OR REPLACE FUNCTION private.inspections_check_location() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_distance real;
  v_allowed real;
  v_x integer;
  v_y integer;
begin
  -- Check permission FIRST, so nobody can use the error messages to map
  -- parcels they are not allowed to see. (No user id = server / SQL editor.)
  if (select private.person()) is not null
     and not (select private.is_admin())
     and not new.after_switching_off -- submit_report has checked this one
     and not ((select private.my_role()) = 'inspector' and private.can_see_parcel(new.parcel_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if new.photo_date > now() + interval '1 day' then
    raise exception 'Photo date is in the future' using errcode = 'check_violation';
  end if;

  select r.pixel_x, r.pixel_y into v_x, v_y from public.report_requests r where r.id = new.request_id;
  v_distance := extensions.st_distance(
    new.location::extensions.geography,
    private.report_place(new.parcel_id, v_x, v_y)::extensions.geography);
  if v_distance is null then
    raise exception 'Parcel % not found', new.parcel_id;
  end if;

  v_allowed := private.report_allowed_m(v_x, new.gps_accuracy_m::real);
  if v_distance > v_allowed then
    raise exception 'too_far' using errcode = 'check_violation',
      detail = format('%s m away (allowed: %s m)', round(v_distance::numeric, 1), v_allowed);
  end if;

  new.distance_to_parcel_m := v_distance;
  if tg_op = 'INSERT' then
    select p.role into new.collector_role from public.profiles p where p.id = new.inspector_id;
  end if;
  return new;
end;
$$;

drop function public.submit_report(uuid, uuid, double precision, double precision, real, smallint, smallint, text, text[], timestamptz);
create function public.submit_report(p_request uuid, p_number uuid, p_lat double precision, p_lng double precision, p_accuracy_m real, p_crop smallint, p_second_crop smallint,
                                     p_note text, p_photos text[], p_made_at timestamptz default now(), p_not_real boolean default false) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := (select private.person());
  v_req public.report_requests;
  v_id uuid;
  v_made timestamptz := least(coalesce(p_made_at, now()), now());
  v_off timestamptz; -- when the admin switched this inspector off
begin
  -- A report that was made while the inspector still worked here is taken once, also after switching off.
  select p.off_at into v_off from public.profiles p where p.id = v_uid and p.role = 'inspector' and not p.is_active;
  if (select private.my_role()) is distinct from 'inspector' and (v_off is null or v_made > v_off) then raise exception 'not allowed' using errcode = '42501'; end if;
  select id into v_id from public.inspections where number = p_number and inspector_id = v_uid;
  if found then return v_id; end if; -- the answer was lost, not the report
  select * into v_req from public.report_requests where id = p_request and inspector_id = v_uid for update;
  if not found or (v_off is null and v_req.status <> 'cancelled' and not private.can_see_parcel(v_req.parcel_id)) then raise exception 'not allowed' using errcode = '42501'; end if;
  -- Made before the cancelling: the visit was real, so the admin gets it, marked.
  if v_req.status = 'cancelled' and v_made > coalesce(v_req.closed_at, v_made) then raise exception 'cancelled'; end if;
  if v_req.status not in ('waiting', 'rejected', 'cancelled') then raise exception 'already_sent'; end if;
  if coalesce(cardinality(p_photos), 0) <> v_req.photos_needed then raise exception 'wrong_photo_count'; end if;
  if exists (select 1 from unnest(p_photos) as x(path) where not exists (select 1 from private.files f where f.path = x.path and f.owner_id = v_uid)
             or exists (select 1 from public.inspection_photos ip where ip.photo_path = x.path)) then raise exception 'bad_photo'; end if;
  if p_accuracy_m is null or p_accuracy_m < 0 then raise exception 'bad_location'; end if;
  insert into public.inspections (parcel_id, inspector_id, request_id, number, location, gps_accuracy_m, photo_date, crop_id, second_crop_id, is_mixed_parcel, note, after_cancelling, after_switching_off, position_not_real)
  values (v_req.parcel_id, v_uid, v_req.id, p_number, extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326), round(p_accuracy_m::numeric, 1),
          v_made, p_crop, p_second_crop, p_second_crop is not null, nullif(btrim(p_note), ''), v_req.status = 'cancelled', v_off is not null, coalesce(p_not_real, false))
  returning id into v_id;
  insert into public.inspection_photos (inspection_id, photo_path, position) select v_id, x.path, x.n from unnest(p_photos) with ordinality as x(path, n);
  if v_req.status <> 'cancelled' then update public.report_requests set status = 'pending' where id = v_req.id; end if;
  return v_id;
end;
$$;
grant execute on function public.submit_report(uuid, uuid, double precision, double precision, real, smallint, smallint, text, text[], timestamptz, boolean) to person;

-- May this person still send photos for the request? Also for a late report.
create function public.may_send_photos(p_request uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (select 1 from public.report_requests r join public.profiles p on p.id = r.inspector_id
                 where r.id = p_request and r.inspector_id = (select private.person()) and p.role = 'inspector' and not p.must_choose_password
                   and (r.status in ('waiting', 'rejected', 'cancelled')))
$$;
grant execute on function public.may_send_photos(uuid) to person;

-- 2. A change that is sent twice counts once --------------------------------------------------------------------------------------
create table upkeep.changes (
  id uuid primary key, -- made on the phone, the same for every try
  person uuid not null,
  at timestamptz not null default now(),
  status integer not null,
  answer jsonb
);
create index on upkeep.changes (at);
