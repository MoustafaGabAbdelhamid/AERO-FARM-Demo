-- AERO-FARM database: automatic logic (3 of 4)
--  1. Parcel area (feddan) and centre are worked out from the boundary.
--  2. Inspections: GPS must be inside the parcel, or within the GPS accuracy
--     (at most 15 m) of its edge. Otherwise the database refuses the row.
--  3. When pixel results are loaded, each parcel's status is computed
--     (10% rule) and alerts are created for its farmers.
--  4. Read helpers for the app: parcel shapes and pixel squares as GeoJSON.
--  5. Sensor readings update the device's "last seen" time.

-- 1. Parcel area, centre and UTM zone ---------------------------------------

-- UTM zone (northern hemisphere) for a longitude: EPSG 326xx.
create or replace function private.utm_epsg(p_lng double precision)
returns integer
language sql immutable set search_path = ''
as $$
  select 32600 + (floor((p_lng + 180) / 6)::integer + 1);
$$;

create or replace function private.parcels_fill_geometry()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- 1 feddan = 4200.83 m2
  new.area_feddan := round((extensions.st_area(new.boundary::extensions.geography) / 4200.83)::numeric, 2);
  new.centroid := extensions.st_pointonsurface(new.boundary);
  new.utm_epsg := private.utm_epsg(extensions.st_x(new.centroid));
  return new;
end;
$$;

create trigger parcels_fill_geometry
before insert or update of boundary on public.parcels
for each row execute function private.parcels_fill_geometry();

-- 2. Inspection GPS check -------------------------------------------------

create or replace function private.inspections_check_location()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_distance real;
  v_allowed real;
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

  v_allowed := least(new.gps_accuracy_m, 15);
  if v_distance > v_allowed then
    raise exception 'Photo location is % m outside the parcel (allowed: % m)',
      round(v_distance::numeric, 1), round(v_allowed::numeric, 1)
      using errcode = 'check_violation';
  end if;

  new.distance_to_parcel_m := v_distance;
  if tg_op = 'INSERT' then
    select p.role into new.collector_role from public.profiles p where p.id = new.inspector_id;
  end if;
  return new;
end;
$$;

create trigger inspections_check_location
before insert or update of location, parcel_id, gps_accuracy_m, photo_date on public.inspections
for each row execute function private.inspections_check_location();

-- Verification is always stamped with the admin who did it and the real time.
create or replace function private.inspections_stamp_verification()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.verified_at is distinct from old.verified_at
     or new.verified_by is distinct from old.verified_by then
    if new.verified_at is null and new.verified_by is null then
      return new;                                   -- un-verify
    end if;
    new.verified_by := coalesce((select auth.uid()), new.verified_by);
    new.verified_at := now();
  end if;
  return new;
end;
$$;

create trigger inspections_stamp_verification
before update on public.inspections
for each row execute function private.inspections_stamp_verification();

-- 3. Parcel status (10% rule) and alerts -----------------------------------
--   For each parcel and period (now / week 1 / week 2):
--   * more than 50% of pixels no_data -> 'no_data' ("No clear picture yet")
--   * no healthy..critical pixels      -> 'not_planted'
--   * otherwise the worst label covering at least 10% of the counted
--     (healthy..critical) pixels.
--   Alerts (latest published run only, farmers assigned to the parcel):
--   * now is stressed  -> now_stressed
--   * now is critical  -> now_critical
--   * week 1 critical  -> forecast_critical

create or replace function private.refresh_parcel_status(p_run uuid, p_parcels uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.parcel_status
  where run_id = p_run and parcel_id = any (p_parcels);

  insert into public.parcel_status
    (run_id, parcel_id, horizon, status, worst_share, no_data_share, main_cause, pixel_count)
  with px as (
    select r.parcel_id, h.horizon,
           case h.horizon when 'now' then r.now when 'week_1' then r.week_1 else r.week_2 end as lbl,
           r.vigor, r.water, r.nutrition, r.disease, r.salinity, r.bare
    from public.pixel_results r
    cross join unnest(enum_range(null::public.horizon)) as h(horizon)
    where r.run_id = p_run and r.parcel_id = any (p_parcels)
  ),
  counts as (
    select parcel_id, horizon,
           count(*) as total,
           count(*) filter (where lbl is null or lbl = 'no_data') as nd,
           count(*) filter (where lbl in ('healthy', 'watch', 'stressed', 'critical')) as valid,
           count(*) filter (where lbl = 'critical') as c,
           count(*) filter (where lbl = 'stressed') as s,
           count(*) filter (where lbl = 'watch') as w,
           count(*) filter (where lbl = 'healthy') as h
    from px
    group by parcel_id, horizon
  ),
  decided as (
    select c.*,
           case
             when c.nd::real / c.total > 0.5 then 'no_data'
             when c.valid = 0 then 'not_planted'
             when c.c >= 0.1 * c.valid then 'critical'
             when c.s >= 0.1 * c.valid then 'stressed'
             when c.w >= 0.1 * c.valid then 'watch'
             else 'healthy'
           end::public.health_label as status
    from counts c
  )
  select p_run, d.parcel_id, d.horizon, d.status,
         case d.status
           when 'critical' then d.c::real / d.valid
           when 'stressed' then d.s::real / d.valid
           when 'watch' then d.w::real / d.valid
           when 'healthy' then d.h::real / d.valid
         end,
         d.nd::real / d.total,
         case when d.status in ('watch', 'stressed', 'critical') then (
           select cause from (
             select 'vigor' as cause, avg(px.vigor) as score from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'water', avg(px.water) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'nutrition', avg(px.nutrition) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'disease', avg(px.disease) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'salinity', avg(px.salinity) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
           ) scores
           where score is not null and score > 0
           order by score desc
           limit 1
         ) end,
         d.total
  from decided d;

  -- Alerts only for the newest published week.
  if exists (
    select 1 from public.weekly_runs r
    where r.id = p_run and r.is_published
      and not exists (
        select 1 from public.weekly_runs n
        where n.is_published and n.week_start > r.week_start
      )
  ) then
    insert into public.alerts (run_id, parcel_id, farmer_id, kind, status, main_cause)
    select ps.run_id, ps.parcel_id, a.profile_id,
           case
             when ps.horizon = 'week_1' then 'forecast_critical'
             when ps.status = 'critical' then 'now_critical'
             else 'now_stressed'
           end::public.alert_kind,
           ps.status, ps.main_cause
    from public.parcel_status ps
    join public.parcels pa on pa.id = ps.parcel_id
    join public.assignments a
      on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
    join public.profiles pr on pr.id = a.profile_id and pr.role = 'farmer' and pr.is_active
    where ps.run_id = p_run
      and ps.parcel_id = any (p_parcels)
      and (
        (ps.horizon = 'now' and ps.status in ('stressed', 'critical'))
        or (ps.horizon = 'week_1' and ps.status = 'critical')
      )
    on conflict (run_id, parcel_id, farmer_id, kind) do nothing;
  end if;
end;
$$;

create or replace function private.pixel_results_after_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  rec record;
begin
  for rec in
    select run_id, array_agg(distinct parcel_id) as parcels
    from new_rows
    group by run_id
  loop
    perform private.refresh_parcel_status(rec.run_id, rec.parcels);
  end loop;
  return null;
end;
$$;

create trigger pixel_results_after_insert
after insert on public.pixel_results
referencing new table as new_rows
for each statement execute function private.pixel_results_after_insert();

-- 4. Read helpers for the app (they respect the caller's RLS) --------------

-- Parcel outlines as GeoJSON.
create view public.parcel_shapes
with (security_invoker = true)
as
select p.id, p.farm_id, p.name, p.crop_id,
       c.name_en as crop_en, c.name_ar as crop_ar,
       p.area_feddan,
       extensions.st_asgeojson(p.boundary)::json as boundary,
       extensions.st_y(p.centroid) as centre_lat,
       extensions.st_x(p.centroid) as centre_lng
from public.parcels p
left join public.crops c on c.id = p.crop_id;

revoke all on public.parcel_shapes from public, anon;
grant select on public.parcel_shapes to authenticated;

-- One parcel's pixel squares (10 m x 10 m) for a run, as GeoJSON polygons.
-- If no run is given, the newest published run that has pixels for the parcel.
create or replace function public.parcel_pixel_map(p_parcel uuid, p_run uuid default null)
returns table (
  run_id uuid,
  pixel_x integer,
  pixel_y integer,
  now public.health_label,
  week_1 public.health_label,
  week_2 public.health_label,
  conf_now real,
  conf_week_1 real,
  conf_week_2 real,
  vigor real, water real, nutrition real, disease real, salinity real, bare real,
  centre_lat double precision,
  centre_lng double precision,
  square json
)
language sql stable security invoker set search_path = ''
as $$
  with chosen as (
    select coalesce(p_run, (
      select r.id
      from public.weekly_runs r
      where r.is_published
        and exists (select 1 from public.pixel_results x where x.run_id = r.id and x.parcel_id = p_parcel)
      order by r.week_start desc, r.created_at desc
      limit 1
    )) as id
  )
  select x.run_id, x.pixel_x, x.pixel_y, x.now, x.week_1, x.week_2,
         x.conf_now, x.conf_week_1, x.conf_week_2,
         x.vigor, x.water, x.nutrition, x.disease, x.salinity, x.bare,
         extensions.st_y(c.pt), extensions.st_x(c.pt),
         extensions.st_asgeojson(extensions.st_transform(
           extensions.st_makeenvelope(x.pixel_x - 5, x.pixel_y - 5, x.pixel_x + 5, x.pixel_y + 5, pa.utm_epsg),
           4326), 7)::json
  from public.pixel_results x
  join public.parcels pa on pa.id = x.parcel_id
  cross join chosen
  cross join lateral (
    select extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(x.pixel_x, x.pixel_y), pa.utm_epsg), 4326) as pt
  ) c
  where x.parcel_id = p_parcel and x.run_id = chosen.id;
$$;

revoke all on function public.parcel_pixel_map(uuid, uuid) from public, anon;
grant execute on function public.parcel_pixel_map(uuid, uuid) to authenticated;

-- 5. Sensor readings mark the device as seen ------------------------------

create or replace function private.sensor_readings_touch_device()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.devices
     set last_seen_at = greatest(coalesce(last_seen_at, new.measured_at), new.measured_at)
   where id = new.device_id;
  return new;
end;
$$;

create trigger sensor_readings_touch_device
after insert on public.sensor_readings
for each row execute function private.sensor_readings_touch_device();

-- New functions are executable by PUBLIC by default: close that.
revoke all on function private.parcels_fill_geometry() from public, anon, authenticated;
revoke all on function private.utm_epsg(double precision) from public, anon, authenticated;
revoke all on function private.inspections_check_location() from public, anon, authenticated;
revoke all on function private.inspections_stamp_verification() from public, anon, authenticated;
revoke all on function private.refresh_parcel_status(uuid, uuid[]) from public, anon, authenticated;
revoke all on function private.pixel_results_after_insert() from public, anon, authenticated;
revoke all on function private.sensor_readings_touch_device() from public, anon, authenticated;
