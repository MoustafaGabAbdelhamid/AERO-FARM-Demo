-- AERO-FARM database: real satellite pictures in, a stand-in ("double") for the final model.
--
--   new KML -> parcels -> 10 m squares
--     step 1  server function "satellite": reads the REAL Sentinel-2 pictures (open files on AWS,
--             the same L2A product the model uses) and gives every square's light values to sat_store,
--             which works out the indices                      -> private.model_inputs
--     step 2  model_double: reads private.model_inputs, writes pixel_results and parcel_status
--             (later: the final model, loaded with private.load_model_run; no app change is needed)
--     step 3  sat_finish: shows the new weeks, replaces the old ones, makes the alerts
--
-- private.model_inputs has the columns of the final model's input, so the double takes
-- the same inputs and gives the same outputs. Its formulas were worked out from the model's
-- first results:
--   vegetation  = 65% NDVI (0.15..0.55) + 35% MSAVI (0.10..0.40)
--   chlorophyll = NDRE (0.06..0.30)     water = NDMI (-0.10..0.09)
--   salinity    = SI (0.22 = salty .. 0.06 = safe)
--   forecast    = the same rule after following the change of the last 15 days (close to the model's, not exact)
-- Weeks made this way have source 'ndvi_rule': a real picture, judged by a simple rule.

-- 1. The inputs --------------------------------------------------------------------------------

alter table public.weekly_runs add column if not exists farm_id uuid references public.farms (id) on delete cascade;
create index if not exists weekly_runs_farm_idx on public.weekly_runs (farm_id, week_start desc);

create table private.model_inputs (
  run_id uuid not null references public.weekly_runs (id) on delete cascade,
  parcel_id uuid not null,
  pixel_x integer not null,
  pixel_y integer not null,
  pixel_coverage_pct real not null,
  is_pure_s2 boolean not null,                       -- the whole 10 m square is inside the parcel
  is_clear boolean not null,                         -- false: cloud, cloud shadow or no picture
  b2 real, b3 real, b4 real, b5 real, b6 real, b7 real, b8 real, b8a real, b11 real, b12 real,
  ndvi real, msavi real, ndre real, ndre_8a real, cire real, ndmi real, bsi real, si_proxy real,
  dndvi_15d real, dndre_15d real, dndmi_15d real,    -- change over 15 days; empty = no earlier clear picture
  primary key (run_id, parcel_id, pixel_x, pixel_y),
  foreign key (parcel_id, pixel_x, pixel_y)
    references public.parcel_pixels (parcel_id, pixel_x, pixel_y) on delete cascade
);
create index model_inputs_parcel_idx on private.model_inputs (parcel_id, pixel_x, pixel_y);
alter table private.model_inputs enable row level security;   -- no rules: the app never reads it
revoke all on private.model_inputs from public, anon, authenticated;

-- The light values while a week is being read, one row per band: its value under every square,
-- in the order of sat_squares. Emptied as soon as the week is worked out.
create table private.sat_bands (
  run_id uuid not null references public.weekly_runs (id) on delete cascade,
  band text not null,
  light integer[] not null,
  primary key (run_id, band)
);
alter table private.sat_bands enable row level security;
revoke all on private.sat_bands from public, anon, authenticated;

-- 2. The model double --------------------------------------------------------------------------

-- One square's or one parcel's inputs -> its measures, state and reason, now (k = 0) and in one
-- and two weeks (k = 1, 2). This is the only place with the threshold.
create function private.model_rule(
  p_ndvi double precision, p_msavi double precision, p_ndre double precision, p_ndmi double precision,
  p_si double precision, p_dndvi double precision, p_dndre double precision, p_dndmi double precision)
returns table (k integer, vegetation real, chlorophyll real, water real, salinity real, score real,
               state public.health_state, cause text)
language sql immutable set search_path = ''
as $$
  with ahead as (
    -- Each index as 0..100 between its two limits.
    select t.k,
           0.65 * least(100, greatest(0, 100 * (p_ndvi + 0.5 * t.k * p_dndvi - 0.15) / 0.40))
             + 0.35 * least(100, greatest(0, 100 * (p_msavi - 0.10) / 0.30)) as veg,
           least(100, greatest(0, 100 * (p_ndre + 0.1 * t.k * p_dndre - 0.06) / 0.24)) as chl,
           least(100, greatest(0, 100 * (p_ndmi + 0.6 * t.k * p_dndmi + 0.10) / 0.19)) as wat
    from generate_series(0, 2) as t(k)
  ),
  scored as (
    select a.*, 0.35 * a.veg + 0.35 * a.chl + 0.30 * a.wat as total, least(a.veg, a.chl, a.wat) as lowest
    from ahead a
  ),
  judged as (
    select s.*, case
             -- Almost no plants and no chlorophyll at all: the land is between seasons.
             when p_ndvi < 0.20 and p_ndre < 0 then 'transition'
             when s.total >= 48 and s.lowest >= 35 then 'healthy'
             else 'not_healthy'
           end as st
    from scored s
  )
  select j.k, j.veg::real, j.chl::real, j.wat::real,
         least(100, greatest(0, 100 * (0.22 - p_si) / 0.16))::real, j.total::real, j.st::public.health_state,
         case when j.st = 'not_healthy' then   -- the main reason: the lowest measure
           case j.lowest when j.wat then 'water' when j.chl then 'chlorophyll' else 'vegetation' end
         end
  from judged j;
$$;

create function private.model_double(p_run uuid, p_parcels uuid[])
returns integer   -- squares answered
language plpgsql set search_path = ''
as $$
declare
  v_count integer;
begin
  -- Squares. A parcel with no crop is between seasons, whatever the picture shows.
  insert into public.pixel_results
    (run_id, parcel_id, pixel_x, pixel_y, now, week_1, week_2, cause, cause_week_1, cause_week_2,
     score, vegetation, chlorophyll, water, salinity)
  select i.run_id, i.parcel_id, i.pixel_x, i.pixel_y, a.st[1], a.st[2], a.st[3], a.cs[1], a.cs[2], a.cs[3],
         a.score, a.veg, a.chl, a.wat, a.sal
  from private.model_inputs i
  join public.parcels p on p.id = i.parcel_id
  cross join lateral (
    select array_agg(case when p.crop_id is null then 'transition' else m.state end order by m.k) as st,
           array_agg(case when p.crop_id is not null then m.cause end order by m.k) as cs,
           max(m.score) filter (where m.k = 0) as score, max(m.vegetation) filter (where m.k = 0) as veg,
           max(m.chlorophyll) filter (where m.k = 0) as chl, max(m.water) filter (where m.k = 0) as wat,
           max(m.salinity) filter (where m.k = 0) as sal
    from private.model_rule(i.ndvi, i.msavi, i.ndre, i.ndmi, i.si_proxy,
                            coalesce(i.dndvi_15d, 0), coalesce(i.dndre_15d, 0), coalesce(i.dndmi_15d, 0)) m
  ) a
  where i.run_id = p_run and i.parcel_id = any (p_parcels) and i.is_clear
  union all
  select i.run_id, i.parcel_id, i.pixel_x, i.pixel_y, 'no_data', 'no_data', 'no_data',
         null, null, null, null, null, null, null, null
  from private.model_inputs i
  where i.run_id = p_run and i.parcel_id = any (p_parcels) and not i.is_clear;
  get diagnostics v_count = row_count;

  -- The parcel: the same rule on its average picture. Like the model's: only squares fully inside, or
  -- all of them by their share if fewer than 3 are. Squares under cloud don't count; if they are
  -- more than half of the parcel, it has no clear picture this week.
  insert into public.parcel_status
    (run_id, parcel_id, horizon, status, main_cause, no_data_share, pixel_count,
     score, vegetation, chlorophyll, water, salinity)
  with weighted as (
    select i.*, case when not i.is_clear then 0
                     when count(*) filter (where i.is_pure_s2 and i.is_clear) over w >= 3
                       then case when i.is_pure_s2 then 1 else 0 end
                     else i.pixel_coverage_pct end as wt
    from private.model_inputs i
    where i.run_id = p_run and i.parcel_id = any (p_parcels)
    window w as (partition by i.parcel_id)
  ),
  mean as (
    select w.parcel_id, count(*) as squares, avg(case when w.is_clear then 0 else 1 end) as hidden,
           sum(w.ndvi * w.wt) / nullif(sum(w.wt), 0) as ndvi, sum(w.msavi * w.wt) / nullif(sum(w.wt), 0) as msavi,
           sum(w.ndre * w.wt) / nullif(sum(w.wt), 0) as ndre, sum(w.ndmi * w.wt) / nullif(sum(w.wt), 0) as ndmi,
           sum(w.si_proxy * w.wt) / nullif(sum(w.wt), 0) as si,
           coalesce(sum(w.dndvi_15d * w.wt) / nullif(sum(w.wt) filter (where w.dndvi_15d is not null), 0), 0) as dndvi,
           coalesce(sum(w.dndre_15d * w.wt) / nullif(sum(w.wt) filter (where w.dndre_15d is not null), 0), 0) as dndre,
           coalesce(sum(w.dndmi_15d * w.wt) / nullif(sum(w.wt) filter (where w.dndmi_15d is not null), 0), 0) as dndmi
    from weighted w
    group by w.parcel_id
  )
  select p_run, a.parcel_id, (array['now', 'week_1', 'week_2'])[1 + m.k]::public.horizon, s.st,
         case when s.st = 'not_healthy' then m.cause end, a.hidden, a.squares,
         -- The measures belong to the picture, so only to "now".
         case when s.numbers then m.score end, case when s.numbers then m.vegetation end,
         case when s.numbers then m.chlorophyll end, case when s.numbers then m.water end,
         case when s.numbers then m.salinity end
  from mean a
  join public.parcels p on p.id = a.parcel_id
  cross join lateral private.model_rule(a.ndvi, a.msavi, a.ndre, a.ndmi, a.si, a.dndvi, a.dndre, a.dndmi) m
  cross join lateral (
    select case when a.hidden > 0.5 or a.ndvi is null then 'no_data'
                when p.crop_id is null then 'transition' else m.state end::public.health_state as st,
           m.k = 0 and a.hidden <= 0.5 and a.ndvi is not null as numbers
  ) s;
  return v_count;
end;
$$;

-- 3. What the server function "satellite" uses (only the server can call these) ---------------

-- The farm's squares: { epsg, parcels: [id], squares: [[parcel number, x, y], ...] }.
create function public.sat_squares(p_farm uuid)
returns json
language sql stable security definer set search_path = ''
as $$
  with mine as (
    select p.id, p.utm_epsg, row_number() over (order by p.id) - 1 as n
    from public.parcels p where p.farm_id = p_farm
  )
  select json_build_object(
    'epsg', (select case when count(distinct utm_epsg) = 1 then min(utm_epsg) end from mine),
    'parcels', (select json_agg(id order by n) from mine),
    'squares', (select json_agg(json_build_array(m.n, x.pixel_x, x.pixel_y) order by m.n, x.pixel_x, x.pixel_y)
                from mine m join public.parcel_pixels x on x.parcel_id = m.id));
$$;

-- A new, still hidden week. Empty answer = nothing to do: the model's own results are there, or
-- this very picture already is.
--   p_ground: the satellite's ground map (SCL) under every square, to know the cloudy ones.
create function public.sat_start(p_farm uuid, p_picture date, p_ground integer[])
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_week date := date_trunc('week', p_picture)::date;
  v_run uuid;
begin
  if exists (select 1 from public.weekly_runs r
             where r.week_start = v_week and r.is_published
               and (r.source = 'model' or (r.source = 'ndvi_rule' and r.picture_date = p_picture))
               and exists (select 1 from public.parcel_status s join public.parcels p on p.id = s.parcel_id
                           where s.run_id = r.id and p.farm_id = p_farm)) then
    return null;
  end if;
  -- What an interrupted try left behind.
  delete from public.weekly_runs where farm_id = p_farm and week_start = v_week and not is_published;
  insert into public.weekly_runs (farm_id, week_start, picture_date, source, model_version, is_published)
  values (p_farm, v_week, p_picture, 'ndvi_rule', 'double-1', false)
  returning id into v_run;
  insert into private.sat_bands (run_id, band, light) values (v_run, 'scl', p_ground);
  return v_run;
end;
$$;

-- One band's light values.
create function public.sat_band(p_run uuid, p_band text, p_light integer[])
returns void
language sql security definer set search_path = ''
as $$
  insert into private.sat_bands (run_id, band, light) values (p_run, p_band, p_light)
  on conflict (run_id, band) do update set light = excluded.light;
$$;

-- When all bands are in: light values of some parcels -> indices -> the model double.
create function public.sat_store(p_run uuid, p_parcels uuid[])
returns integer
language plpgsql security definer set search_path = ''
set enable_nestloop = off   -- thousands of squares: always join them in bulk, also when the tables are new
as $$
declare
  v_farm uuid;
  v_picture date;
  v_before uuid;
  v_days integer;
begin
  select farm_id, picture_date into strict v_farm, v_picture from public.weekly_runs where id = p_run and not is_published;
  if (select count(*) from private.sat_bands where run_id = p_run) <> 11
     or (select count(distinct cardinality(light)) from private.sat_bands where run_id = p_run) <> 1 then
    raise exception 'Not all bands are in';
  end if;
  -- The earlier picture for "change over 15 days": the one nearest to 15 days before.
  select r.id, v_picture - r.picture_date into v_before, v_days
  from public.weekly_runs r
  where r.farm_id = v_farm and r.picture_date between v_picture - 24 and v_picture - 8
    and exists (select 1 from private.model_inputs i where i.run_id = r.id)
  order by abs(v_picture - r.picture_date - 15), r.is_published
  limit 1;

  -- Asked again after a lost answer: start these parcels over.
  delete from public.pixel_results where run_id = p_run and parcel_id = any (p_parcels);
  delete from public.parcel_status where run_id = p_run and parcel_id = any (p_parcels);
  delete from private.model_inputs where run_id = p_run and parcel_id = any (p_parcels);

  insert into private.model_inputs
    (run_id, parcel_id, pixel_x, pixel_y, pixel_coverage_pct, is_pure_s2, is_clear,
     b2, b3, b4, b5, b6, b7, b8, b8a, b11, b12,
     ndvi, msavi, ndre, ndre_8a, cire, ndmi, bsi, si_proxy, dndvi_15d, dndre_15d, dndmi_15d)
  with squares as materialized (
    select x.parcel_id, x.pixel_x as x, x.pixel_y as y,
           row_number() over (order by x.parcel_id, x.pixel_x, x.pixel_y) as n
    from public.parcel_pixels x
    join public.parcels p on p.id = x.parcel_id
    where p.farm_id = v_farm
  ),
  light as materialized (
    select q.parcel_id, q.x, q.y,
           max(v.value) filter (where b.band = 'scl') in (2, 4, 5, 6, 7)   -- dark, plants, bare, water, unclassified
             and min(v.value) > 0 as clear,
           (max(v.value) filter (where b.band = 'blue'))::real / 10000 as b2,
           (max(v.value) filter (where b.band = 'green'))::real / 10000 as b3,
           (max(v.value) filter (where b.band = 'red'))::real / 10000 as b4,
           (max(v.value) filter (where b.band = 'rededge1'))::real / 10000 as b5,
           (max(v.value) filter (where b.band = 'rededge2'))::real / 10000 as b6,
           (max(v.value) filter (where b.band = 'rededge3'))::real / 10000 as b7,
           (max(v.value) filter (where b.band = 'nir'))::real / 10000 as b8,
           (max(v.value) filter (where b.band = 'nir08'))::real / 10000 as b8a,
           (max(v.value) filter (where b.band = 'swir16'))::real / 10000 as b11,
           (max(v.value) filter (where b.band = 'swir22'))::real / 10000 as b12
    from private.sat_bands b
    cross join lateral unnest(b.light) with ordinality as v(value, n)
    join squares q on q.n = v.n
    where b.run_id = p_run and q.parcel_id = any (p_parcels)
    group by q.parcel_id, q.x, q.y
  ),
  indexed as materialized (
    select l.*,
           case when clear then (b8 - b4) / nullif(b8 + b4, 0) end as ndvi,
           case when clear then (2 * b8 + 1 - sqrt(greatest(0, power(2 * b8 + 1, 2) - 8 * (b8 - b4)))) / 2 end as msavi,
           case when clear then (b8 - b5) / nullif(b8 + b5, 0) end as ndre,
           case when clear then (b8a - b5) / nullif(b8a + b5, 0) end as ndre_8a,
           case when clear then b7 / nullif(b5, 0) - 1 end as cire,
           case when clear then (b8 - b11) / nullif(b8 + b11, 0) end as ndmi,
           case when clear then ((b11 + b4) - (b8 + b2)) / nullif((b11 + b4) + (b8 + b2), 0) end as bsi,
           case when clear then sqrt(greatest(0, b2 * b4)) end as si
    from light l
  )
  select p_run, n.parcel_id, n.x, n.y, 100 * px.inside_share, px.inside_share >= 0.999,
         n.clear and n.ndvi is not null and n.ndre is not null and n.ndmi is not null,
         n.b2, n.b3, n.b4, n.b5, n.b6, n.b7, n.b8, n.b8a, n.b11, n.b12,
         n.ndvi, n.msavi, n.ndre, n.ndre_8a, n.cire, n.ndmi, n.bsi, n.si,
         (n.ndvi - o.ndvi) * 15 / v_days, (n.ndre - o.ndre) * 15 / v_days, (n.ndmi - o.ndmi) * 15 / v_days
  from indexed n
  join public.parcel_pixels px on px.parcel_id = n.parcel_id and px.pixel_x = n.x and px.pixel_y = n.y
  left join private.model_inputs o
    on o.run_id = v_before and o.parcel_id = n.parcel_id and o.pixel_x = n.x and o.pixel_y = n.y and o.is_clear;

  return private.model_double(p_run, p_parcels);
end;
$$;

-- All asked weeks are in: show them, remove what they replace, make the alerts.
create function public.sat_finish(p_farm uuid)
returns integer   -- new weeks shown
language plpgsql security definer set search_path = ''
as $$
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
        < (select count(*) from public.parcels p where p.farm_id = p_farm);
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

-- 4. Remove what this replaces -----------------------------------------------------------------
-- No more made-up satellite pictures; and a model (double or real) always gives the parcel
-- results itself.

drop trigger if exists pixel_results_after_insert on public.pixel_results;
drop function if exists private.pixel_results_after_insert();
drop function if exists private.refresh_parcel_status(uuid, uuid[]);
drop function if exists private.make_mock_history(uuid, integer, date);
drop function if exists private.make_mock_run(date, integer, uuid);
drop function if exists private.fill_mock_run(uuid, date, integer, uuid, uuid[]);
drop function if exists private.stored_grid(uuid[]);
drop function if exists private.delete_mock_runs();
drop function if exists private.rnd(text);
drop function if exists private.health_state_of(double precision, double precision, double precision);
drop function if exists private.health_cause(double precision, double precision, double precision);
drop function if exists private.health_score(double precision, double precision, double precision);
drop function if exists public.admin_fill_demo_week(uuid, uuid[]);
drop function if exists public.admin_start_demo_week(uuid, integer);

revoke all on function private.model_rule(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function private.model_double(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.sat_squares(uuid) from public, anon, authenticated;
revoke all on function public.sat_start(uuid, date, integer[]) from public, anon, authenticated;
revoke all on function public.sat_band(uuid, text, integer[]) from public, anon, authenticated;
revoke all on function public.sat_store(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.sat_finish(uuid) from public, anon, authenticated;
grant execute on function public.sat_squares(uuid) to service_role;
grant execute on function public.sat_start(uuid, date, integer[]) to service_role;
grant execute on function public.sat_band(uuid, text, integer[]) to service_role;
grant execute on function public.sat_store(uuid, uuid[]) to service_role;
grant execute on function public.sat_finish(uuid) to service_role;
