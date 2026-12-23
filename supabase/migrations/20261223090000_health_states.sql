-- AERO-FARM database: results in the shape of the real model.
--
--   * Three states for every 10 m square and every parcel: healthy, not_healthy, transition
--     (seasonal transition), plus no_data when clouds hide the ground.
--   * Four measures, 0..100 (higher is better): vegetation, chlorophyll, water, and salinity
--     (how safe the soil is from salt). score = 35% vegetation + 35% chlorophyll + 30% water.
--   * The threshold (it reproduces the model's first results):
--     healthy = score at least 48 AND vegetation, chlorophyll and water each at least 35.
--   * A parcel's state comes from its AVERAGE measures, not from "the worst 10%" any more.
--   * A square counts when at least 25% of it is inside the parcel (was: more than 50%), and is
--     drawn cut to the parcel's edge.
--   * Made-up results are deleted here and made again in the new shape (see the end).

-- 0. Only made-up results may be thrown away --------------------------------------------------

do $$
begin
  if exists (select 1 from public.weekly_runs where source <> 'mock') then
    raise exception 'There are real results: convert them first';
  end if;
end;
$$;
delete from public.weekly_runs;          -- pixels, statuses and alerts go with them

-- 1. Types and columns ------------------------------------------------------------------------

drop function public.parcel_pixel_map(uuid, uuid);
drop function private.mock_label(double precision);
drop function private.mock_level(double precision, double precision, integer);

create type public.health_state as enum ('healthy', 'not_healthy', 'transition', 'no_data');

alter table public.pixel_results
  alter column now type public.health_state using now::text::public.health_state,
  alter column week_1 type public.health_state using week_1::text::public.health_state,
  alter column week_2 type public.health_state using week_2::text::public.health_state,
  drop column vigor, drop column water, drop column nutrition,
  drop column disease, drop column salinity, drop column bare,
  add column score real check (score between 0 and 100),
  add column vegetation real check (vegetation between 0 and 100),
  add column chlorophyll real check (chlorophyll between 0 and 100),
  add column water real check (water between 0 and 100),
  add column salinity real check (salinity between 0 and 100),
  add column cause text check (cause in ('vegetation', 'chlorophyll', 'water', 'salinity')),
  add column cause_week_1 text check (cause_week_1 in ('vegetation', 'chlorophyll', 'water', 'salinity')),
  add column cause_week_2 text check (cause_week_2 in ('vegetation', 'chlorophyll', 'water', 'salinity'));

alter table public.parcel_status
  alter column status type public.health_state using status::text::public.health_state,
  drop column worst_share,
  add column score real check (score between 0 and 100),
  add column vegetation real check (vegetation between 0 and 100),
  add column chlorophyll real check (chlorophyll between 0 and 100),
  add column water real check (water between 0 and 100),
  add column salinity real check (salinity between 0 and 100);

alter type public.alert_kind rename to alert_kind_old;
create type public.alert_kind as enum ('now_not_healthy', 'forecast_not_healthy');
alter table public.alerts
  alter column kind type public.alert_kind using kind::text::public.alert_kind,
  alter column status type public.health_state using status::text::public.health_state;
drop type public.alert_kind_old;
drop type public.health_label;

alter table public.parcel_pixels drop constraint parcel_pixels_inside_share_check;
alter table public.parcel_pixels
  add constraint parcel_pixels_inside_share_check check (inside_share >= 0.25 and inside_share <= 1);

-- 2. The threshold, in one place --------------------------------------------------------------

create function private.health_score(p_vegetation double precision, p_chlorophyll double precision, p_water double precision)
returns double precision
language sql immutable set search_path = ''
as $$
  select 0.35 * p_vegetation + 0.35 * p_chlorophyll + 0.30 * p_water;
$$;

create function private.health_state_of(p_vegetation double precision, p_chlorophyll double precision, p_water double precision)
returns public.health_state
language sql immutable set search_path = ''
as $$
  select case
    when p_vegetation is null or p_chlorophyll is null or p_water is null then 'no_data'
    when private.health_score(p_vegetation, p_chlorophyll, p_water) >= 48
         and least(p_vegetation, p_chlorophyll, p_water) >= 35 then 'healthy'
    else 'not_healthy'
  end::public.health_state;
$$;

-- The main reason: the lowest of the three measures.
create function private.health_cause(p_vegetation double precision, p_chlorophyll double precision, p_water double precision)
returns text
language sql immutable set search_path = ''
as $$
  select case least(p_vegetation, p_chlorophyll, p_water)
    when p_water then 'water' when p_chlorophyll then 'chlorophyll' when p_vegetation then 'vegetation' end;
$$;

-- 3. Parcel status from its squares, and alerts -----------------------------------------------
--   now:       more than half the squares no_data -> no_data; more than half in transition ->
--              transition; else the threshold on the average measures of the other squares.
--   forecasts: the state more than half of the squares will have.

create or replace function private.refresh_parcel_status(p_run uuid, p_parcels uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.parcel_status
  where run_id = p_run and parcel_id = any (p_parcels);

  insert into public.parcel_status
    (run_id, parcel_id, horizon, status, no_data_share, main_cause, pixel_count,
     score, vegetation, chlorophyll, water, salinity)
  with px as (
    select r.parcel_id, h.horizon,
           coalesce(case h.horizon when 'now' then r.now when 'week_1' then r.week_1 else r.week_2 end, 'no_data') as st,
           case h.horizon when 'now' then r.cause when 'week_1' then r.cause_week_1 else r.cause_week_2 end as cause,
           r.score, r.vegetation, r.chlorophyll, r.water, r.salinity
    from public.pixel_results r
    cross join unnest(enum_range(null::public.horizon)) as h(horizon)
    where r.run_id = p_run and r.parcel_id = any (p_parcels)
  ),
  sums as (
    select parcel_id, horizon, count(*) as total,
           count(*) filter (where st = 'no_data') as nd,
           count(*) filter (where st = 'transition') as tr,
           count(*) filter (where st = 'not_healthy') as nh,
           count(*) filter (where st = 'healthy') as h,
           mode() within group (order by cause) as common_cause,
           avg(vegetation) filter (where st in ('healthy', 'not_healthy')) as veg,
           avg(chlorophyll) filter (where st in ('healthy', 'not_healthy')) as chl,
           avg(water) filter (where st in ('healthy', 'not_healthy')) as wat,
           avg(salinity) filter (where st in ('healthy', 'not_healthy')) as sal,
           avg(vegetation) as veg_all, avg(chlorophyll) as chl_all, avg(water) as wat_all, avg(salinity) as sal_all
    from px
    group by parcel_id, horizon
  ),
  decided as (
    select s.*,
           case
             when s.nd > 0.5 * s.total then 'no_data'
             when s.tr > 0.5 * (s.total - s.nd) then 'transition'
             when s.horizon = 'now' and s.veg is not null then private.health_state_of(s.veg, s.chl, s.wat)::text
             when s.nh > s.h then 'not_healthy'
             else 'healthy'
           end::public.health_state as status
    from sums s
  )
  select p_run, d.parcel_id, d.horizon, d.status, d.nd::real / d.total,
         case when d.status = 'not_healthy' then
           case when d.horizon = 'now' then coalesce(private.health_cause(d.veg, d.chl, d.wat), d.common_cause)
                else d.common_cause end
         end,
         d.total,
         m.score, m.veg, m.chl, m.wat, m.sal
  from decided d
  -- The measures belong to the picture, so only to "now".
  left join lateral (
    select private.health_score(v.veg, v.chl, v.wat)::real as score,
           v.veg::real as veg, v.chl::real as chl, v.wat::real as wat, v.sal::real as sal
    from (select case when d.status = 'transition' then d.veg_all else d.veg end as veg,
                 case when d.status = 'transition' then d.chl_all else d.chl end as chl,
                 case when d.status = 'transition' then d.wat_all else d.wat end as wat,
                 case when d.status = 'transition' then d.sal_all else d.sal end as sal) v
  ) m on d.horizon = 'now' and d.status <> 'no_data';

  perform private.make_parcel_alerts(p_run, p_parcels);
end;
$$;

-- Alerts for the farm owners of these parcels, from each parcel's newest published week only:
--   not healthy now -> now_not_healthy;  healthy now but not next week -> forecast_not_healthy.
create function private.make_parcel_alerts(p_run uuid, p_parcels uuid[])
returns void
language sql security definer set search_path = ''
as $$
  insert into public.alerts (run_id, parcel_id, owner_id, kind, status, main_cause)
  select ps.run_id, ps.parcel_id, a.profile_id,
         case ps.horizon when 'now' then 'now_not_healthy' else 'forecast_not_healthy' end::public.alert_kind,
         ps.status, ps.main_cause
  from public.parcel_status ps
  join public.weekly_runs r on r.id = ps.run_id and r.is_published
  join public.parcels pa on pa.id = ps.parcel_id
  join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  where ps.run_id = p_run
    and ps.parcel_id = any (p_parcels)
    and ps.status = 'not_healthy'
    and (ps.horizon = 'now'
         or (ps.horizon = 'week_1' and not exists (
               select 1 from public.parcel_status n
               where n.run_id = ps.run_id and n.parcel_id = ps.parcel_id
                 and n.horizon = 'now' and n.status = 'not_healthy')))
    and not exists (
      select 1 from public.parcel_status later
      join public.weekly_runs lr on lr.id = later.run_id and lr.is_published
      where later.parcel_id = ps.parcel_id and later.horizon = 'now' and lr.week_start > r.week_start)
  on conflict (run_id, parcel_id, owner_id, kind) do nothing;
$$;

-- Loaded model files bring their own parcel results, so the loader switches this off.
create or replace function private.pixel_results_after_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  rec record;
begin
  if current_setting('aerofarm.parcel_results_given', true) = 'yes' then
    return null;
  end if;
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

-- A parcel given to a farm owner: its newest week's alerts appear (its results are not touched).
create or replace function private.assignments_make_alerts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_run uuid;
begin
  if new.parcel_id is null or private.role_of(new.profile_id) <> 'farm_owner' then
    return null;
  end if;

  select r.id into v_run
  from public.weekly_runs r
  join public.parcel_status s on s.run_id = r.id and s.parcel_id = new.parcel_id and s.horizon = 'now'
  where r.is_published
  order by r.week_start desc, r.created_at desc
  limit 1;

  if v_run is not null then
    perform private.make_parcel_alerts(v_run, array[new.parcel_id]);
  end if;
  return null;
end;
$$;

create or replace function private.alerts_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
begin
  select jsonb_agg(jsonb_build_object(
           'to', t.token,
           'sound', 'default',
           'title', case when pr.language = 'ar' then 'تنبيه من AERO-FARM' else 'AERO-FARM alert' end,
           'body', pa.name || ': ' || case
             when pr.language = 'ar' then case n.kind
               when 'now_not_healthy' then 'غير سليم'
               else 'قد تصبح غير سليمة الأسبوع القادم' end
             else case n.kind
               when 'now_not_healthy' then 'not healthy'
               else 'may not be healthy next week' end
             end,
           'data', jsonb_build_object('screen', 'alerts', 'alertId', n.id)
         ))
    into v_messages
  from new_rows n
  join public.parcels pa on pa.id = n.parcel_id
  join public.profiles pr on pr.id = n.owner_id and pr.is_active
  join public.push_tokens t on t.profile_id = n.owner_id;

  if v_messages is not null then
    begin
      -- Expo takes at most 100 messages per request.
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        body := chunk.msgs,
        headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb
      )
      from (
        select jsonb_agg(m) as msgs
        from (select m, (row_number() over () - 1) / 100 as grp
              from jsonb_array_elements(v_messages) m) x
        group by grp
      ) chunk;
    exception when others then
      raise warning 'push alerts not sent: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;

-- 4. What the app reads -----------------------------------------------------------------------

-- Each parcel's newest published week (farms may have different newest weeks).
create view public.parcel_latest_status
with (security_invoker = true)
as
select distinct on (s.parcel_id, s.horizon)
       s.parcel_id, s.horizon, s.run_id, s.status, s.main_cause,
       s.score, s.vegetation, s.chlorophyll, s.water, s.salinity,
       r.week_start, r.picture_date, r.source
from public.parcel_status s
join public.weekly_runs r on r.id = s.run_id
where r.is_published
order by s.parcel_id, s.horizon, r.week_start desc, r.created_at desc;

revoke all on public.parcel_latest_status from public, anon;
grant select on public.parcel_latest_status to authenticated;

-- One parcel's squares for a run (default: its newest), each cut to the parcel's edge.
create function public.parcel_pixel_map(p_parcel uuid, p_run uuid default null)
returns table (
  run_id uuid, pixel_x integer, pixel_y integer,
  now public.health_state, week_1 public.health_state, week_2 public.health_state,
  score real, vegetation real, chlorophyll real, water real, salinity real,
  cause text, cause_week_1 text, cause_week_2 text,
  centre_lat double precision, centre_lng double precision,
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
  ),
  shape as (
    select pa.utm_epsg, extensions.st_transform(pa.boundary, pa.utm_epsg) as geom
    from public.parcels pa where pa.id = p_parcel
  )
  select x.run_id, x.pixel_x, x.pixel_y, x.now, x.week_1, x.week_2,
         x.score, x.vegetation, x.chlorophyll, x.water, x.salinity,
         x.cause, x.cause_week_1, x.cause_week_2,
         extensions.st_y(c.pt), extensions.st_x(c.pt),
         extensions.st_asgeojson(extensions.st_transform(c.piece, 4326), 7)::json
  from public.pixel_results x
  cross join chosen
  cross join shape s
  cross join lateral (
    -- The biggest piece, if the parcel's edge cuts the square in two.
    select d.geom as piece,
           extensions.st_transform(extensions.st_pointonsurface(d.geom), 4326) as pt
    from extensions.st_dump(extensions.st_collectionextract(extensions.st_intersection(
           s.geom,
           extensions.st_makeenvelope(x.pixel_x - 5, x.pixel_y - 5, x.pixel_x + 5, x.pixel_y + 5, s.utm_epsg)), 3)) d
    order by extensions.st_area(d.geom) desc
    limit 1
  ) c
  where x.parcel_id = p_parcel and x.run_id = chosen.id;
$$;

revoke all on function public.parcel_pixel_map(uuid, uuid) from public, anon;
grant execute on function public.parcel_pixel_map(uuid, uuid) to authenticated;

-- 5. Squares: at least 25% inside -------------------------------------------------------------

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
  where s.inside_m2 >= 25;
$$;

-- 6. Made-up results in the same shape --------------------------------------------------------
-- Each planted parcel follows one "story", in name order (state now -> next week -> week after):
--   1 healthy   2 healthy, then not healthy   3 not healthy   4 healthy   5 not healthy, recovering
--   6 healthy, slowly worse   7 healthy with a low score   8 healthy   (then it repeats)
-- Parcels with no crop are in seasonal transition.

create or replace function private.fill_mock_run(p_run uuid, p_week_start date, p_weeks_ago integer, p_farm uuid, p_batch uuid[] default null)
returns integer
language plpgsql set search_path = ''
as $$
declare
  v_count integer;
  v_parcels uuid[];
  v_missing uuid[];
begin
  select array_agg(p.id) into v_parcels
  from public.parcels p
  where p_farm is null or p.farm_id = p_farm;
  if v_parcels is null then
    raise exception 'No parcels found';
  end if;
  p_batch := coalesce(p_batch, v_parcels);

  select array_agg(p) into v_missing
  from unnest(p_batch) as p
  where not exists (select 1 from public.parcel_pixels x where x.parcel_id = p);
  if v_missing is not null then
    perform private.build_parcel_pixels(v_missing);
  end if;

  insert into public.pixel_results
    (run_id, parcel_id, pixel_x, pixel_y, now, week_1, week_2,
     score, vegetation, chlorophyll, water, salinity, cause, cause_week_1, cause_week_2)
  with ranked as (
    select p.id, p.crop_id,
           (row_number() over (partition by p.farm_id, (p.crop_id is null) order by p.name) - 1)::integer % 8 as story
    from public.parcels p
    where p.id = any (v_parcels)
  ),
  params as (
    select r.id, r.crop_id,
           (array[0.12, 0.66, 0.92, 0.22, 0.95, 0.42, 0.62, 0.15])[1 + r.story] as level_now,
           (array[0.00, 0.17, 0.04, 0.00, -0.16, 0.06, 0.00, 0.01])[1 + r.story] as slope,
           0.3 + 0.4 * private.rnd(r.id::text || 'cx') as cx,
           0.3 + 0.4 * private.rnd(r.id::text || 'cy') as cy,
           (array['water', 'chlorophyll', 'vegetation'])
             [1 + floor(private.rnd(r.id::text || 'cause') * 3)::integer] as weak
    from ranked r
  ),
  grid as (
    select g.parcel_id, g.pixel_x, g.pixel_y, pr.crop_id, pr.level_now, pr.slope, pr.weak,
           0.45 + 0.75 * exp(-(power(g.rel_x - pr.cx, 2) + power(g.rel_y - pr.cy, 2)) / 0.18) as patch,
           24 * (private.rnd(g.pixel_x || ':' || g.pixel_y || ':v') - 0.5) as j_v,
           24 * (private.rnd(g.pixel_x || ':' || g.pixel_y || ':c') - 0.5) as j_c,
           24 * (private.rnd(g.pixel_x || ':' || g.pixel_y || ':w') - 0.5) as j_w,
           24 * (private.rnd(g.pixel_x || ':' || g.pixel_y || ':s') - 0.5) as j_s
    from private.stored_grid(p_batch) g
    join params pr on pr.id = g.parcel_id
  ),
  -- The measures at three times: this picture, next week, the week after.
  measured as (
    select g.parcel_id, g.pixel_x, g.pixel_y, g.crop_id, t.k,
           case when g.crop_id is null then greatest(0, 11 + g.j_v / 3)
                else least(100, greatest(0, 82 - (case g.weak when 'vegetation' then 75 else 36 end) * q.bad + g.j_v)) end as veg,
           case when g.crop_id is null then greatest(0, 2 + g.j_c / 6)
                else least(100, greatest(0, 82 - (case g.weak when 'chlorophyll' then 75 else 36 end) * q.bad + g.j_c)) end as chl,
           case when g.crop_id is null then greatest(0, 5 + g.j_w / 3)
                else least(100, greatest(0, 82 - (case g.weak when 'water' then 75 else 36 end) * q.bad + g.j_w)) end as wat,
           case when g.crop_id is null then 34 + g.j_s / 2
                else least(100, greatest(0, 84 - 30 * q.bad + g.j_s)) end as sal
    from grid g
    cross join generate_series(0, 2) as t(k)
    cross join lateral (
      -- Past weeks go a little up and down, so a parcel's history is not a flat line.
      select greatest(0.05, least(1.0, greatest(0.05, g.level_now + g.slope * (t.k - p_weeks_ago)))
             + case when t.k < p_weeks_ago
                    then 0.22 * (private.rnd(g.parcel_id::text || ':' || (p_weeks_ago - t.k)) - 0.5) else 0 end) * g.patch as bad
    ) q
  ),
  judged as (
    select m.*,
           case when m.crop_id is null then 'transition'::public.health_state
                else private.health_state_of(m.veg, m.chl, m.wat) end as st
    from measured m
  )
  select p_run, j.parcel_id, j.pixel_x, j.pixel_y,
         max(j.st) filter (where j.k = 0), max(j.st) filter (where j.k = 1), max(j.st) filter (where j.k = 2),
         (max(private.health_score(j.veg, j.chl, j.wat)) filter (where j.k = 0))::real,
         (max(j.veg) filter (where j.k = 0))::real, (max(j.chl) filter (where j.k = 0))::real,
         (max(j.wat) filter (where j.k = 0))::real, (max(j.sal) filter (where j.k = 0))::real,
         max(private.health_cause(j.veg, j.chl, j.wat)) filter (where j.k = 0 and j.st = 'not_healthy'),
         max(private.health_cause(j.veg, j.chl, j.wat)) filter (where j.k = 1 and j.st = 'not_healthy'),
         max(private.health_cause(j.veg, j.chl, j.wat)) filter (where j.k = 2 and j.st = 'not_healthy')
  from judged j
  group by j.parcel_id, j.pixel_x, j.pixel_y;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function private.make_mock_run(p_week_start date, p_weeks_ago integer, p_farm uuid default null)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_run uuid;
begin
  -- The picture is from the Friday.
  insert into public.weekly_runs (week_start, picture_date, source, model_version)
  values (p_week_start, p_week_start + 4, 'mock', 'mock-3')
  returning id into v_run;
  perform private.fill_mock_run(v_run, p_week_start, p_weeks_ago, p_farm, null);
  return v_run;
end;
$$;

-- 13 weeks that end in the week of p_last. Newest first, so only the newest week makes alerts.
drop function private.make_mock_history(uuid, integer);
create function private.make_mock_history(p_farm uuid default null, p_weeks integer default 13,
  p_last date default date_trunc('week', now() at time zone 'Africa/Cairo')::date - 7)
returns integer
language plpgsql set search_path = ''
as $$
begin
  for k in 0..(p_weeks - 1) loop
    perform private.make_mock_run(p_last - 7 * k, k, p_farm);
  end loop;
  return p_weeks;
end;
$$;

-- 7. Loading a real model file (one farm, one picture) ----------------------------------------
--   p_parcels:  [{name, state, state_1, state_2, cause, cause_1, cause_2, score, veg, chl, wat, sal}]
--   p_sections: [[parcel name, lng, lat, state, state_1, state_2, cause, cause_1, cause_2,
--                 score, veg, chl, wat, sal], ...]   (any point inside the 10 m square)
-- The parcel results are the model's own; nothing is worked out again. Loading the same week
-- again replaces it.

create function private.load_model_run(p_farm uuid, p_picture date, p_model text, p_parcels jsonb, p_sections jsonb)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_run uuid;
  v_week date := date_trunc('week', p_picture)::date;
  v_ids uuid[];
  v_px integer;
begin
  select array_agg(p.id) into v_ids from public.parcels p where p.farm_id = p_farm;
  if (select count(*) from jsonb_array_elements(p_parcels) e
      where not exists (select 1 from public.parcels p where p.farm_id = p_farm and p.name = e ->> 'name')) > 0 then
    raise exception 'The file has parcels that are not on this farm';
  end if;

  delete from public.weekly_runs r
  where r.week_start = v_week
    and exists (select 1 from public.parcel_status s where s.run_id = r.id and s.parcel_id = any (v_ids));

  insert into public.weekly_runs (week_start, picture_date, source, model_version)
  values (v_week, p_picture, 'model', p_model)
  returning id into v_run;

  perform set_config('aerofarm.parcel_results_given', 'yes', true);
  insert into public.pixel_results
    (run_id, parcel_id, pixel_x, pixel_y, now, week_1, week_2, cause, cause_week_1, cause_week_2,
     score, vegetation, chlorophyll, water, salinity)
  select v_run, p.id,
         (floor(extensions.st_x(c.pt) / 10) * 10 + 5)::integer,
         (floor(extensions.st_y(c.pt) / 10) * 10 + 5)::integer,
         (e ->> 3)::public.health_state, (e ->> 4)::public.health_state, (e ->> 5)::public.health_state,
         e ->> 6, e ->> 7, e ->> 8,
         (e ->> 9)::real, (e ->> 10)::real, (e ->> 11)::real, (e ->> 12)::real, (e ->> 13)::real
  from jsonb_array_elements(p_sections) e
  join public.parcels p on p.farm_id = p_farm and p.name = e ->> 0
  cross join lateral (
    select extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(
             (e ->> 1)::double precision, (e ->> 2)::double precision), 4326), p.utm_epsg) as pt
  ) c;
  get diagnostics v_px = row_count;
  perform set_config('aerofarm.parcel_results_given', '', true);
  if v_px <> jsonb_array_length(p_sections) then
    raise exception 'Only % of % squares could be loaded', v_px, jsonb_array_length(p_sections);
  end if;

  insert into public.parcel_status
    (run_id, parcel_id, horizon, status, main_cause, no_data_share, pixel_count,
     score, vegetation, chlorophyll, water, salinity)
  select v_run, p.id, h.horizon,
         (e ->> h.st)::public.health_state, e ->> h.cs, 0,
         (select count(*) from public.pixel_results x where x.run_id = v_run and x.parcel_id = p.id),
         case when h.horizon = 'now' then (e ->> 'score')::real end,
         case when h.horizon = 'now' then (e ->> 'veg')::real end,
         case when h.horizon = 'now' then (e ->> 'chl')::real end,
         case when h.horizon = 'now' then (e ->> 'wat')::real end,
         case when h.horizon = 'now' then (e ->> 'sal')::real end
  from jsonb_array_elements(p_parcels) e
  join public.parcels p on p.farm_id = p_farm and p.name = e ->> 'name'
  cross join (values ('now'::public.horizon, 'state', 'cause'),
                     ('week_1'::public.horizon, 'state_1', 'cause_1'),
                     ('week_2'::public.horizon, 'state_2', 'cause_2')) as h(horizon, st, cs);

  perform private.make_parcel_alerts(v_run, v_ids);
  return jsonb_build_object('run', v_run, 'squares', v_px, 'parcels', jsonb_array_length(p_parcels));
end;
$$;

revoke all on function private.health_score(double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function private.health_state_of(double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function private.health_cause(double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function private.make_parcel_alerts(uuid, uuid[]) from public, anon, authenticated;
revoke all on function private.make_mock_history(uuid, integer, date) from public, anon, authenticated;
revoke all on function private.load_model_run(uuid, date, text, jsonb, jsonb) from public, anon, authenticated;

-- 8. Alexandria, and the extra edge squares --------------------------------------------------
-- The made-up weeks are made again right after this change, outside it:
--   select private.make_mock_history(null, 13, date '2026-12-14');   (or one week at a time)

insert into public.governorates (name_en, name_ar) values ('Alexandria', 'الإسكندرية')
on conflict (name_en) do nothing;

select private.build_parcel_pixels(array(select id from public.parcels));
