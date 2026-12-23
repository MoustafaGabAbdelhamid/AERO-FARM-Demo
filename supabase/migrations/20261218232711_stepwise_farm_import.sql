-- AERO-FARM database: add a farm in short steps (big farms timed out).
--
-- The cloud stops any one request from the app after 8 seconds. Making a big farm in one
-- request (shapes + 10 m squares + 13 weeks of demo results for every square) took longer,
-- so the app now does it in steps, each one short:
--   1. admin_import_farm      the farm and its parcel shapes            -> farm id + parcel ids
--   2. admin_build_pixels     the 10 m squares of ONE parcel            (once per parcel)
--   3. admin_start_demo_week  starts ONE week of made-up results for the farm (13 times, optional)
--   4. admin_fill_demo_week   fills that week for a small group of parcels (a few per week)
-- The screen shows the progress. Demo weeks also got faster: they now reuse the stored
-- squares instead of cutting the parcels into squares again every week.

-- 1. Shapes only --------------------------------------------------------------------------

drop function if exists public.admin_import_farm(smallint, text, text, jsonb, boolean);

create or replace function public.admin_import_farm(
  p_governorate smallint,
  p_farm_name text,
  p_kml_path text,
  p_parcels jsonb
)
returns jsonb   -- { "farm": <uuid>, "parcels": [<uuid>, ...] }
language plpgsql
security definer
set search_path = ''
as $$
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
  values (p_governorate, trim(p_farm_name), p_kml_path, (select auth.uid()))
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
  where p.farm_id = v_farm and (p.area_feddan is null or p.area_feddan <= 0 or p.area_feddan > 5000)
  limit 1;
  if v_bad is not null then
    raise exception 'Parcel "%" has no usable shape or is too big', v_bad using errcode = 'check_violation';
  end if;

  return jsonb_build_object('farm', v_farm, 'parcels', to_jsonb(v_ids));
end;
$$;

revoke all on function public.admin_import_farm(smallint, text, text, jsonb) from public, anon;
grant execute on function public.admin_import_farm(smallint, text, text, jsonb) to authenticated;

-- 2. The squares of one parcel --------------------------------------------------------------

create or replace function public.admin_build_pixels(p_parcel uuid)
returns integer   -- how many squares were added
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return private.build_parcel_pixels(array[p_parcel]);
end;
$$;

revoke all on function public.admin_build_pixels(uuid) from public, anon;
grant execute on function public.admin_build_pixels(uuid) to authenticated;

-- 3 + 4. Demo results, one week at a time, filled in small groups of parcels ---------------
-- p_weeks_ago: 12 (oldest) .. 0 (this week). Call oldest first, so alerts come from the newest.

create or replace function public.admin_start_demo_week(p_farm uuid, p_weeks_ago integer)
returns uuid   -- the new week (run); fill it with admin_fill_demo_week
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_this_monday date := date_trunc('week', now() at time zone 'Africa/Cairo')::date;
  v_run uuid;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_weeks_ago < 0 or p_weeks_ago > 52 then
    raise exception 'weeks ago must be 0..52' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.farms f where f.id = p_farm) then
    raise exception 'No such farm' using errcode = 'no_data_found';
  end if;
  insert into public.weekly_runs (week_start, picture_date, source, model_version)
  values (v_this_monday - 7 * p_weeks_ago, v_this_monday - 7 * p_weeks_ago + 2, 'mock', 'mock-2')
  returning id into v_run;
  return v_run;
end;
$$;

create or replace function public.admin_fill_demo_week(p_run uuid, p_parcels uuid[])
returns integer   -- squares filled
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_week date;
  v_farm uuid;
  v_this_monday date := date_trunc('week', now() at time zone 'Africa/Cairo')::date;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select r.week_start into v_week from public.weekly_runs r where r.id = p_run and r.source = 'mock';
  if v_week is null then
    raise exception 'No such demo week' using errcode = 'no_data_found';
  end if;
  -- All parcels of one group must be on one farm.
  select min(p.farm_id::text)::uuid into v_farm from public.parcels p where p.id = any (p_parcels);
  if v_farm is null or exists (select 1 from public.parcels p where p.id = any (p_parcels) and p.farm_id <> v_farm) then
    raise exception 'Parcels must belong to one farm' using errcode = 'check_violation';
  end if;
  return private.fill_mock_run(p_run, v_week, ((v_this_monday - v_week) / 7)::integer, v_farm, p_parcels);
end;
$$;

revoke all on function public.admin_start_demo_week(uuid, integer) from public, anon;
grant execute on function public.admin_start_demo_week(uuid, integer) to authenticated;
revoke all on function public.admin_fill_demo_week(uuid, uuid[]) from public, anon;
grant execute on function public.admin_fill_demo_week(uuid, uuid[]) to authenticated;

-- Faster demo weeks: use the stored squares (parcel_pixels) instead of cutting the parcels
-- into squares again. Parcels with no stored squares yet get them first. Where the problem
-- patch sits (rel_x, rel_y) is now measured across the parcel's own squares.
create or replace function private.stored_grid(p_parcels uuid[])
returns table (parcel_id uuid, pixel_x integer, pixel_y integer, rel_x double precision, rel_y double precision)
language sql stable set search_path = ''
as $$
  select px.parcel_id, px.pixel_x, px.pixel_y,
         (px.pixel_x - min(px.pixel_x) over w + 5)::double precision
           / nullif(max(px.pixel_x) over w - min(px.pixel_x) over w + 10, 0),
         (px.pixel_y - min(px.pixel_y) over w + 5)::double precision
           / nullif(max(px.pixel_y) over w - min(px.pixel_y) over w + 10, 0)
  from public.parcel_pixels px
  where px.parcel_id = any (p_parcels)
  window w as (partition by px.parcel_id);
$$;

-- Fill one week (run) for a group of parcels (p_batch; null = all of the farm). The story of each
-- parcel and the cloud are worked out over the whole farm, so groups fit together.
create or replace function private.fill_mock_run(p_run uuid, p_week_start date, p_weeks_ago integer, p_farm uuid, p_batch uuid[] default null)
returns integer
language plpgsql set search_path = ''
as $$
declare
  v_count integer;
  v_parcels uuid[];
  v_missing uuid[];
  v_cloudy boolean := (p_weeks_ago = 5);   -- one cloudy week in the history
begin
  select array_agg(p.id) into v_parcels
  from public.parcels p
  where p_farm is null or p.farm_id = p_farm;

  if v_parcels is null then
    raise exception 'No parcels found';
  end if;

  p_batch := coalesce(p_batch, v_parcels);

  -- Only parcels that have no squares yet are cut into squares.
  select array_agg(p) into v_missing
  from unnest(p_batch) as p
  where not exists (select 1 from public.parcel_pixels x where x.parcel_id = p);
  if v_missing is not null then
    perform private.build_parcel_pixels(v_missing);
  end if;

  insert into public.pixel_results
    (run_id, parcel_id, pixel_x, pixel_y,
     now, week_1, week_2, conf_now, conf_week_1, conf_week_2,
     vigor, water, nutrition, disease, salinity, bare)
  with ranked as (
    select p.id, p.crop_id, p.farm_id,
           (row_number() over (partition by p.farm_id, (p.crop_id is null) order by p.name) - 1)::integer % 8 as story
    from public.parcels p
    where p.id = any (v_parcels)
  ),
  params as (
    select r.id, r.crop_id, r.farm_id,
           (array[0.15, 0.40, 0.50, 0.15, 0.66, 0.26, 0.36, 0.15])[1 + r.story] as s_now,
           (array[0.00, 0.13, 0.14, 0.00, -0.12, 0.06, -0.01, 0.00])[1 + r.story] as slope,
           0.3 + 0.4 * private.rnd(r.id::text || 'cx') as cx,
           0.3 + 0.4 * private.rnd(r.id::text || 'cy') as cy,
           (array['water', 'nutrition', 'disease', 'salinity', 'vigor'])
             [1 + floor(private.rnd(r.id::text || 'cause') * 5)::integer] as cause
    from ranked r
  ),
  farm_span as (
    -- west and east edge of each farm, for the cloud (from all its squares, not only this group)
    select p.farm_id, min(px.pixel_x) as x_min, max(px.pixel_x) as x_max
    from public.parcel_pixels px
    join public.parcels p on p.id = px.parcel_id
    where p.id = any (v_parcels)
    group by p.farm_id
  ),
  grid as (
    select g.*, pr.crop_id, pr.s_now, pr.slope, pr.cause,
           exp(-(power(g.rel_x - pr.cx, 2) + power(g.rel_y - pr.cy, 2)) / (2 * 0.09)) as patch,
           0.14 * (private.rnd(g.pixel_x || ':' || g.pixel_y || ':' || p_week_start) - 0.5) as jitter,
           (g.pixel_x - fs.x_min)::double precision / nullif(fs.x_max - fs.x_min, 0) as farm_x
    from private.stored_grid(p_batch) g
    join params pr on pr.id = g.parcel_id
    join farm_span fs on fs.farm_id = pr.farm_id
  ),
  scored as (
    select g.parcel_id, g.pixel_x, g.pixel_y, g.crop_id, g.cause,
           greatest(0, least(1, 0.08 + private.mock_level(g.s_now, g.slope, -p_weeks_ago) * g.patch + g.jitter)) as score,
           greatest(0, least(1, 0.08 + private.mock_level(g.s_now, g.slope, 1 - p_weeks_ago) * g.patch + g.jitter)) as score_1,
           greatest(0, least(1, 0.08 + private.mock_level(g.s_now, g.slope, 2 - p_weeks_ago) * g.patch + g.jitter)) as score_2,
           private.rnd(g.pixel_x || ':' || g.pixel_y || ':conf:' || p_week_start) as noise,
           (v_cloudy and coalesce(g.farm_x, 0) < 0.4) as under_cloud
    from grid g
  )
  select p_run, s.parcel_id, s.pixel_x, s.pixel_y,
         case when s.under_cloud then 'no_data'
              when s.crop_id is null then 'not_planted'
              else private.mock_label(s.score) end::public.health_label,
         case when s.under_cloud then 'no_data'
              when s.crop_id is null then 'not_planted'
              else private.mock_label(s.score_1) end::public.health_label,
         case when s.under_cloud then 'no_data'
              when s.crop_id is null then 'not_planted'
              else private.mock_label(s.score_2) end::public.health_label,
         case when s.under_cloud then null else (0.82 + 0.15 * s.noise)::real end,
         case when s.under_cloud then null else (0.68 + 0.15 * s.noise)::real end,
         case when s.under_cloud then null else (0.52 + 0.15 * s.noise)::real end,
         case when s.crop_id is null or s.under_cloud then null
              else (case when s.cause = 'vigor' then s.score else s.score * 0.3 * s.noise end)::real end,
         case when s.crop_id is null or s.under_cloud then null
              else (case when s.cause = 'water' then s.score else s.score * 0.3 * s.noise end)::real end,
         case when s.crop_id is null or s.under_cloud then null
              else (case when s.cause = 'nutrition' then s.score else s.score * 0.3 * s.noise end)::real end,
         case when s.crop_id is null or s.under_cloud then null
              else (case when s.cause = 'disease' then s.score else s.score * 0.3 * s.noise end)::real end,
         case when s.crop_id is null or s.under_cloud then null
              else (case when s.cause = 'salinity' then s.score else s.score * 0.3 * s.noise end)::real end,
         case when s.under_cloud then null when s.crop_id is null then 0.9::real else 0::real end
  from scored s;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The whole-farm version (used by make_mock_history for seeding): one week for every parcel.
create or replace function private.make_mock_run(p_week_start date, p_weeks_ago integer, p_farm uuid default null)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_run uuid;
begin
  insert into public.weekly_runs (week_start, picture_date, source, model_version)
  values (p_week_start, p_week_start + 2, 'mock', 'mock-2')
  returning id into v_run;
  perform private.fill_mock_run(v_run, p_week_start, p_weeks_ago, p_farm, null);
  return v_run;
end;
$$;

revoke all on function private.stored_grid(uuid[]) from public, anon, authenticated;
revoke all on function private.make_mock_run(date, integer, uuid) from public, anon, authenticated;
revoke all on function private.fill_mock_run(uuid, date, integer, uuid, uuid[]) from public, anon, authenticated;
