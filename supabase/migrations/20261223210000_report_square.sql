-- AERO-FARM database: a report is asked for one exact 10 m square of the parcel.
--
--   * The admin picks the square; the request keeps it (pixel_x, pixel_y).
--   * The inspector must stand in that square. A phone's GPS is never exact, so he may be as far
--     from its edge as his phone says it can be wrong: at least 5 m, at most 15 m.
--   * Requests made before this have no square and keep the old rule: within 30 m of the parcel.

alter table public.report_requests
  add column pixel_x integer,
  add column pixel_y integer,
  add constraint report_requests_square_whole check ((pixel_x is null) = (pixel_y is null)),
  add constraint report_requests_square_fkey foreign key (parcel_id, pixel_x, pixel_y)
    references public.parcel_pixels (parcel_id, pixel_x, pixel_y) on delete set null (pixel_x, pixel_y);
create index report_requests_square_idx on public.report_requests (parcel_id, pixel_x, pixel_y);

comment on column public.inspections.distance_to_parcel_m is
  'Metres from the asked square (or from the parcel, for requests without a square). 0 = inside.';

-- The place a report must be made: the square cut to the parcel's edge, or the whole parcel.
create function private.report_place(p_parcel uuid, p_x integer, p_y integer)
returns extensions.geometry
language sql stable security definer set search_path = ''
as $$
  select case when p_x is null then p.boundary else
    extensions.st_transform(extensions.st_intersection(
      extensions.st_transform(p.boundary, p.utm_epsg),
      extensions.st_makeenvelope(p_x - 5, p_y - 5, p_x + 5, p_y + 5, p.utm_epsg)), 4326) end
  from public.parcels p
  where p.id = p_parcel;
$$;

-- How far from it is still accepted, in metres.
create function private.report_allowed_m(p_x integer, p_accuracy_m real)
returns real
language sql immutable set search_path = ''
as $$
  select case when p_x is null then 30 else least(15, greatest(5, coalesce(p_accuracy_m, 5))) end::real;
$$;
revoke all on function private.report_place(uuid, integer, integer) from public, anon, authenticated;
revoke all on function private.report_allowed_m(integer, real) from public, anon, authenticated;

create or replace function private.inspections_check_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_distance real;
  v_allowed real;
  v_x integer;
  v_y integer;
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

-- The same check before he takes photos. Only for a request the caller may see.
drop function public.check_inspection_spot(uuid, double precision, double precision, real);
create function public.check_inspection_spot(
  p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real)
returns table (distance_m real, allowed_m real, ok boolean)
language sql stable security definer set search_path = ''
as $$
  select d.dist::real, d.allowed, d.dist <= d.allowed
  from (
    select extensions.st_distance(
             extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
             private.report_place(r.parcel_id, r.pixel_x, r.pixel_y)::extensions.geography) as dist,
           private.report_allowed_m(r.pixel_x, p_accuracy_m) as allowed
    from public.report_requests r
    where r.id = p_request
      and ((select private.is_admin())
           or (r.inspector_id = (select auth.uid()) and private.can_see_parcel(r.parcel_id)))
  ) d;
$$;
revoke all on function public.check_inspection_spot(uuid, double precision, double precision, real) from public, anon;
grant execute on function public.check_inspection_spot(uuid, double precision, double precision, real) to authenticated;

-- Admin: ask an inspector for reports, each on one square: [{ "parcel": id, "x": 1, "y": 2 }, ...].
-- Parcels that already have an open request for him are skipped. Returns how many were made.
drop function public.admin_request_reports(uuid, uuid[], smallint);
create function public.admin_request_reports(p_inspector uuid, p_squares jsonb, p_photos smallint)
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
  if jsonb_typeof(p_squares) is distinct from 'array' or jsonb_array_length(p_squares) not between 1 and 500 then
    raise exception 'no_parcels' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e
             where not private.person_can_see_parcel(p_inspector, (e ->> 'parcel')::uuid)) then
    raise exception 'no_access' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e
             where not exists (select 1 from public.parcel_pixels x
                               where x.parcel_id = (e ->> 'parcel')::uuid
                                 and x.pixel_x = (e ->> 'x')::integer and x.pixel_y = (e ->> 'y')::integer)) then
    raise exception 'no_square' using errcode = 'P0001';
  end if;

  insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by, pixel_x, pixel_y)
  select distinct on ((e ->> 'parcel')::uuid)
         (e ->> 'parcel')::uuid, p_inspector, p_photos, (select auth.uid()), (e ->> 'x')::integer, (e ->> 'y')::integer
  from jsonb_array_elements(p_squares) e
  on conflict (parcel_id, inspector_id) where status <> 'approved' do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.admin_request_reports(uuid, jsonb, smallint) from public, anon;
grant execute on function public.admin_request_reports(uuid, jsonb, smallint) to authenticated;

-- What the app reads: the square's shape with each request, and whether a report was for a square.
create or replace view public.report_request_list
with (security_invoker = true)
as
select r.id, r.parcel_id, pa.name as parcel_name, pa.farm_id, f.name as farm_name,
       r.inspector_id, pr.full_name as inspector_name, r.photos_needed, r.status, r.requested_at,
       last.id as last_report_id, last.review_note as last_review_note, last.created_at as last_sent_at,
       case when r.pixel_x is not null then
         extensions.st_asgeojson(extensions.st_transform(extensions.st_intersection(
           extensions.st_transform(pa.boundary, pa.utm_epsg),
           extensions.st_makeenvelope(r.pixel_x - 5, r.pixel_y - 5, r.pixel_x + 5, r.pixel_y + 5, pa.utm_epsg)), 4326), 7)::json
       end as square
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

create or replace view public.inspection_list
with (security_invoker = true)
as
select i.id, i.request_id, i.parcel_id, pa.name as parcel_name, pa.farm_id, f.name as farm_name,
       i.inspector_id, pr.full_name as inspector_name,
       i.photo_date, i.gps_accuracy_m, i.distance_to_parcel_m,
       extensions.st_y(i.location) as lat, extensions.st_x(i.location) as lng,
       i.crop_id, i.second_crop_id, pa.crop_id as recorded_crop_id, i.is_mixed_parcel, i.note,
       i.review, i.review_note, i.reviewed_by, i.reviewed_at, i.created_at,
       array(select ip.photo_path from public.inspection_photos ip where ip.inspection_id = i.id order by ip.position)
         as photo_paths,
       (rq.pixel_x is not null) as for_square
from public.inspections i
join public.parcels pa on pa.id = i.parcel_id
join public.farms f on f.id = pa.farm_id
left join public.profiles pr on pr.id = i.inspector_id
left join public.report_requests rq on rq.id = i.request_id;
