-- AERO-FARM database: several reports on one parcel, each on its own square with its own photos.
--
--   * Each square is one report, because the inspector must stand in each of them.
--   * An inspector can have one open request per SQUARE (before: per parcel).
--   * The number of photos is given with each square.

drop index public.report_requests_one_open;
create unique index report_requests_one_open
  on public.report_requests (parcel_id, inspector_id, pixel_x, pixel_y) nulls not distinct
  where status <> 'approved';

-- Admin: ask an inspector for reports: [{ "parcel": id, "x": 1, "y": 2, "photos": 3 }, ...].
-- Squares that already have an open request for him are skipped. Returns how many were made.
drop function public.admin_request_reports(uuid, jsonb, smallint);
create function public.admin_request_reports(p_inspector uuid, p_squares jsonb)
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
  if jsonb_typeof(p_squares) is distinct from 'array' or jsonb_array_length(p_squares) not between 1 and 500 then
    raise exception 'no_squares' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e
             where coalesce((e ->> 'photos')::integer, 0) not between 1 and 10) then
    raise exception 'bad_photo_count' using errcode = 'P0001';
  end if;
  if exists (select 1 from (select distinct (e ->> 'parcel')::uuid as id from jsonb_array_elements(p_squares) e) p
             where not coalesce(private.person_can_see_parcel(p_inspector, p.id), false)) then
    raise exception 'no_access' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_squares) e
             where not exists (select 1 from public.parcel_pixels x
                               where x.parcel_id = (e ->> 'parcel')::uuid
                                 and x.pixel_x = (e ->> 'x')::integer and x.pixel_y = (e ->> 'y')::integer)) then
    raise exception 'no_square' using errcode = 'P0001';
  end if;

  insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by, pixel_x, pixel_y)
  select distinct on (s.parcel, s.x, s.y) s.parcel, p_inspector, s.photos, (select auth.uid()), s.x, s.y
  from (select (e ->> 'parcel')::uuid as parcel, (e ->> 'x')::integer as x, (e ->> 'y')::integer as y,
               (e ->> 'photos')::smallint as photos
        from jsonb_array_elements(p_squares) e) s
  on conflict (parcel_id, inspector_id, pixel_x, pixel_y) where status <> 'approved' do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.admin_request_reports(uuid, jsonb) from public, anon;
grant execute on function public.admin_request_reports(uuid, jsonb) to authenticated;

-- The app also gets the square's name (its centre), to show which squares are already asked.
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
       end as square,
       r.pixel_x, r.pixel_y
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
