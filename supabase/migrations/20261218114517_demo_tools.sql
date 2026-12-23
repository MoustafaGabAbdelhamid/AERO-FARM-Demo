-- AERO-FARM database: demo tools (4 of 4)
-- Made-up ("mock") weekly results until real satellite / model data is ready.
-- They use the REAL 10 m Sentinel-2 pixel grid of each parcel and the exact
-- columns the model's real files will have, so real runs replace them with no app change.
-- Every run made here is marked source = 'mock' (the app shows a "Demo data" badge).
-- Only the database owner can run these (Supabase SQL Editor or the seed file).

-- A repeatable pseudo-random number in [0, 1) from any text.
create or replace function private.rnd(p_key text)
returns double precision
language sql immutable set search_path = ''
as $$
  select ((hashtext(p_key)::bigint & 1048575)::double precision) / 1048576.0;
$$;

-- The 10 m pixels whose square is more than 50% inside each parcel,
-- with their position inside the parcel's box (0..1) for the made-up patterns.
create or replace function private.parcel_grid(p_parcels uuid[])
returns table (parcel_id uuid, pixel_x integer, pixel_y integer, inside_share real,
               rel_x double precision, rel_y double precision)
language sql stable set search_path = ''
as $$
  with g as (
    select p.id, p.utm_epsg as epsg,
           extensions.st_transform(p.boundary, p.utm_epsg) as geom
    from public.parcels p
    where p.id = any (p_parcels)
  ),
  b as (
    select g.*,
           floor(extensions.st_xmin(g.geom) / 10) * 10 as x0,
           ceil(extensions.st_xmax(g.geom) / 10) * 10 as x1,
           floor(extensions.st_ymin(g.geom) / 10) * 10 as y0,
           ceil(extensions.st_ymax(g.geom) / 10) * 10 as y1
    from g
  ),
  cells as (
    select b.id, b.geom, b.x0, b.y0, b.x1, b.y1, x, y,
           extensions.st_makeenvelope(x, y, x + 10, y + 10, b.epsg) as cell
    from b
    cross join generate_series(b.x0::integer, b.x1::integer - 10, 10) as x
    cross join generate_series(b.y0::integer, b.y1::integer - 10, 10) as y
  ),
  shared as (
    select c.*, extensions.st_area(extensions.st_intersection(c.cell, c.geom)) as inside_m2
    from cells c
    where extensions.st_intersects(c.cell, c.geom)
  )
  select s.id, (s.x + 5)::integer, (s.y + 5)::integer,
         least(s.inside_m2 / 100.0, 1)::real,
         (s.x + 5 - s.x0) / nullif(s.x1 - s.x0, 0),
         (s.y + 5 - s.y0) / nullif(s.y1 - s.y0, 0)
  from shared s
  where s.inside_m2 > 50.01;
$$;

-- Fill parcel_pixels for these parcels (the same grid the model's real files must use).
create or replace function private.build_parcel_pixels(p_parcels uuid[])
returns integer
language sql set search_path = ''
as $$
  with ins as (
    insert into public.parcel_pixels (parcel_id, pixel_x, pixel_y, inside_share)
    select g.parcel_id, g.pixel_x, g.pixel_y, g.inside_share
    from private.parcel_grid(p_parcels) g
    on conflict do nothing
    returning 1
  )
  select count(*)::integer from ins;
$$;

-- Score (0 = healthy .. 1 = very bad) to a label.
create or replace function private.mock_label(p_score double precision)
returns public.health_label
language sql immutable set search_path = ''
as $$
  select case
    when p_score < 0.30 then 'healthy'
    when p_score < 0.45 then 'watch'
    when p_score < 0.62 then 'stressed'
    else 'critical'
  end::public.health_label;
$$;

-- How big a parcel's problem patch is at time t (weeks from the newest week:
-- -12 .. 0 = history, 1 = next week, 2 = the week after).
-- p_now is the parcel-status "score" we want this week (see mock_label),
-- p_slope how much it changes per week. Returns the patch height.
-- (0.08 = base score; 0.84 = patch height at the edge of its worst 10%.)
create or replace function private.mock_level(p_now double precision, p_slope double precision, p_t integer)
returns double precision
language sql immutable set search_path = ''
as $$
  select greatest(0, (least(0.9, greatest(0.1, p_now + p_slope * p_t)) - 0.08) / 0.84);
$$;

-- Make one mock run for the given week.
--   p_weeks_ago: 0 = the newest week.
--   p_farm: only this farm's parcels (null = all parcels).
-- Each planted parcel follows one "story", in name order, so every demo farm
-- shows a known mix (this week -> next week -> week after):
--   1 steady healthy      healthy  -> healthy  -> healthy
--   2 getting worse       watch    -> stressed -> critical
--   3 problem coming      stressed -> critical -> critical   (forecast alert)
--   4 steady healthy
--   5 recovering          critical -> stressed -> watch
--   6 early warning       healthy  -> watch    -> watch
--   7 steady watch        watch    -> watch    -> watch
--   8 steady healthy      (then it repeats)
-- Parcels with no crop are not planted (fallow).
-- One cloudy week (5 weeks ago): a cloud covers the west 40% of each farm, so
-- the parcels there show "No clear picture yet" and the rest are partly covered.
create or replace function private.make_mock_run(p_week_start date, p_weeks_ago integer, p_farm uuid default null)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_run uuid;
  v_parcels uuid[];
  v_cloudy boolean := (p_weeks_ago = 5);   -- one cloudy week in the history
begin
  select array_agg(p.id) into v_parcels
  from public.parcels p
  where p_farm is null or p.farm_id = p_farm;

  if v_parcels is null then
    raise exception 'No parcels found';
  end if;

  perform private.build_parcel_pixels(v_parcels);

  insert into public.weekly_runs (week_start, picture_date, source, model_version)
  values (p_week_start, p_week_start + 2, 'mock', 'mock-2')
  returning id into v_run;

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
    -- Per parcel: its story (score this week + change per week), where the
    -- problem patch sits, and its main cause.
    select r.id, r.crop_id, r.farm_id,
           (array[0.15, 0.40, 0.50, 0.15, 0.66, 0.26, 0.36, 0.15])[1 + r.story] as s_now,
           (array[0.00, 0.13, 0.14, 0.00, -0.12, 0.06, -0.01, 0.00])[1 + r.story] as slope,
           0.3 + 0.4 * private.rnd(r.id::text || 'cx') as cx,
           0.3 + 0.4 * private.rnd(r.id::text || 'cy') as cy,
           (array['water', 'nutrition', 'disease', 'salinity', 'vigor'])
             [1 + floor(private.rnd(r.id::text || 'cause') * 5)::integer] as cause
    from ranked r
  ),
  grid as (
    select g.*, pr.crop_id, pr.s_now, pr.slope, pr.cause,
           exp(-(power(g.rel_x - pr.cx, 2) + power(g.rel_y - pr.cy, 2)) / (2 * 0.09)) as patch,
           0.14 * (private.rnd(g.pixel_x || ':' || g.pixel_y || ':' || p_week_start) - 0.5) as jitter,
           -- position across the whole farm, west (0) to east (1), for the cloud
           (g.pixel_x - min(g.pixel_x) over (partition by pr.farm_id))::double precision
             / nullif(max(g.pixel_x) over (partition by pr.farm_id) - min(g.pixel_x) over (partition by pr.farm_id), 0) as farm_x
    from private.parcel_grid(v_parcels) g
    join params pr on pr.id = g.parcel_id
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
  select v_run, s.parcel_id, s.pixel_x, s.pixel_y,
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

  return v_run;
end;
$$;

-- Make p_weeks weeks of mock history ending with the current week.
create or replace function private.make_mock_history(p_farm uuid default null, p_weeks integer default 13)
returns integer
language plpgsql set search_path = ''
as $$
declare
  v_this_monday date := date_trunc('week', now() at time zone 'Africa/Cairo')::date;
  k integer;
begin
  -- Oldest first, so the newest run is loaded last (alerts are made for the newest only).
  for k in reverse (p_weeks - 1)..0 loop
    perform private.make_mock_run(v_this_monday - 7 * k, k, p_farm);
  end loop;
  return p_weeks;
end;
$$;

-- Delete all mock runs (pixels, statuses and alerts go with them).
create or replace function private.delete_mock_runs()
returns integer
language sql set search_path = ''
as $$
  with d as (delete from public.weekly_runs where source = 'mock' returning 1)
  select count(*)::integer from d;
$$;

revoke all on function private.rnd(text) from public, anon, authenticated;
revoke all on function private.parcel_grid(uuid[]) from public, anon, authenticated;
revoke all on function private.build_parcel_pixels(uuid[]) from public, anon, authenticated;
revoke all on function private.mock_label(double precision) from public, anon, authenticated;
revoke all on function private.mock_level(double precision, double precision, integer) from public, anon, authenticated;
revoke all on function private.make_mock_run(date, integer, uuid) from public, anon, authenticated;
revoke all on function private.make_mock_history(uuid, integer) from public, anon, authenticated;
revoke all on function private.delete_mock_runs() from public, anon, authenticated;
