-- The whole database of AERO-FARM on plain PostgreSQL 17 with PostGIS.
--   login    the logins (Better Auth), only for the backend
--   private  what no person can reach: helpers for the access rules, files, the queue of push messages
--   public   the data. The access rules (policies) decide which rows a person sees
-- The backend says who is asking (private.person) and then works with the rights of the role "person".

set check_function_bodies = off; -- functions come before the tables they use
create schema if not exists extensions;
-- The PostGIS image puts its functions into "public" of a new database. Ours live in "extensions".
do $$ begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'postgis' and n.nspname <> 'extensions') then
    drop extension if exists postgis_tiger_geocoder, postgis_topology, address_standardizer, address_standardizer_data_us, fuzzystrmatch cascade;
    drop extension postgis cascade;
    drop schema if exists tiger, tiger_data, topology cascade;
  end if;
end $$;
create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'person') then create role person nologin; end if;
end $$;

revoke all on schema public from public;
alter default privileges revoke execute on functions from public;
grant usage on schema extensions to person;
grant execute on all functions in schema extensions to person;

create schema login;
create table login."user" (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  email text not null unique,
  "emailVerified" boolean not null default false,
  image text,
  username text not null unique,
  "displayUsername" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
create table login.session (
  id uuid primary key default gen_random_uuid(),
  "userId" uuid not null references login."user" (id) on delete cascade,
  token text not null unique,
  "expiresAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
create index on login.session ("userId");
create table login.account (
  id uuid primary key default gen_random_uuid(),
  "userId" uuid not null references login."user" (id) on delete cascade,
  "accountId" text not null,
  "providerId" text not null,
  password text,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
create index on login.account ("userId");
create table login.verification (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
-- Wrong passwords, to slow down guessing.
create table login.wrong_tries (username text not null, address text, at timestamptz not null default now());
create index on login.wrong_tries (username, at);
create index on login.wrong_tries (address, at);

create schema private;

-- Who is asking, for this one request. The backend sets it.
create function private.person() returns uuid
    language sql stable
    set search_path to ''
    as $$ select nullif(current_setting('app.person', true), '')::uuid $$;
grant execute on function private.person() to person;

-- The files in the private folder: photos of reports and the farms' KML files.
create table private.files (
  path text primary key,
  kind text not null check (kind in ('photo', 'kml')),
  owner_id uuid,
  bytes integer not null,
  type text not null,
  created_at timestamptz not null default now()
);

-- Push messages for the worker to send.
create table private.push_queue (
  id bigint generated always as identity primary key,
  messages jsonb not null,
  tries integer not null default 0,
  made_at timestamptz not null default now()
);
alter table private.files enable row level security;
alter table private.push_queue enable row level security;

CREATE TYPE public.alert_kind AS ENUM (
    'now_not_healthy',
    'forecast_not_healthy'
);

CREATE TYPE public.app_role AS ENUM (
    'admin',
    'moderator',
    'farm_owner',
    'inspector'
);

CREATE TYPE public.device_platform AS ENUM (
    'ios',
    'android',
    'web'
);

CREATE TYPE public.health_state AS ENUM (
    'healthy',
    'not_healthy',
    'transition',
    'no_data'
);

CREATE TYPE public.horizon AS ENUM (
    'now',
    'week_1',
    'week_2'
);

CREATE TYPE public.report_review AS ENUM (
    'approved',
    'rejected'
);

CREATE TYPE public.request_status AS ENUM (
    'waiting',
    'pending',
    'approved',
    'rejected'
);

CREATE TYPE public.run_source AS ENUM (
    'mock',
    'ndvi_rule',
    'model'
);

CREATE FUNCTION private.alerts_push() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    -- The worker sends them (Expo takes at most 100 messages at once).
    insert into private.push_queue (messages)
    select jsonb_agg(m)
    from (select m, (row_number() over () - 1) / 100 as grp from jsonb_array_elements(v_messages) m) x
    group by grp;
    notify work;
  end if;
  return null;
end;
$$;

CREATE FUNCTION private.assignments_make_alerts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.build_parcel_pixels(p_parcels uuid[]) RETURNS integer
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  with ins as (
    insert into public.parcel_pixels (parcel_id, pixel_x, pixel_y, inside_share)
    select g.parcel_id, g.pixel_x, g.pixel_y, g.inside_share
    from private.parcel_grid(p_parcels) g
    on conflict do nothing
    returning 1
  )
  select count(*)::integer from ins;
$$;

CREATE FUNCTION private.can_see_farm(p_farm uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select private.is_admin())
      or exists (
        select 1 from public.assignments a
        join public.profiles p on p.id = a.profile_id and p.is_active
        where a.profile_id = (select private.person()) and a.farm_id = p_farm
      );
$$;

CREATE FUNCTION private.can_see_parcel(p_parcel uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select private.is_admin())
      or exists (
        select 1
        from public.parcels pa
        join public.assignments a on a.farm_id = pa.farm_id
        join public.profiles p on p.id = a.profile_id and p.is_active
        where pa.id = p_parcel
          and a.profile_id = (select private.person())
          and (a.parcel_id is null or a.parcel_id = pa.id)
      );
$$;

CREATE FUNCTION private.can_see_profile(p_profile uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_profile = (select private.person())
      or (select private.is_admin())
      or exists (
        select 1 from public.assignments theirs
        where theirs.profile_id = p_profile
          and private.moderates_parcel(theirs.farm_id, theirs.parcel_id)
      );
$$;

CREATE FUNCTION private.device_key_hash(p_key text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select encode(extensions.digest(p_key, 'sha256'), 'hex');
$$;

CREATE FUNCTION private.inspections_check_location() RETURNS trigger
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

CREATE FUNCTION private.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select private.my_role()) = 'admin', false);
$$;

CREATE FUNCTION private.load_model_run(p_farm uuid, p_picture date, p_model text, p_parcels jsonb, p_sections jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.make_parcel_alerts(p_run uuid, p_parcels uuid[]) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.model_double(p_run uuid, p_parcels uuid[]) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.model_rule(p_ndvi double precision, p_msavi double precision, p_ndre double precision, p_ndmi double precision, p_si double precision, p_dndvi double precision, p_dndre double precision, p_dndmi double precision) RETURNS TABLE(k integer, vegetation real, chlorophyll real, water real, salinity real, score real, state public.health_state, cause text)
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.moderates_parcel(p_farm uuid, p_parcel uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select private.my_role()) = 'moderator', false)
     and exists (
       select 1 from public.assignments a
       where a.profile_id = (select private.person())
         and a.farm_id = p_farm
         and (a.parcel_id is null or (p_parcel is not null and a.parcel_id = p_parcel))
     );
$$;

CREATE FUNCTION private.my_role() RETURNS public.app_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.role from public.profiles p
  where p.id = (select private.person()) and p.is_active;
$$;

CREATE FUNCTION private.new_device_key() RETURNS text
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select 'dev_' || encode(extensions.gen_random_bytes(20), 'hex');
$$;

CREATE FUNCTION private.parcel_grid(p_parcels uuid[]) RETURNS TABLE(parcel_id uuid, pixel_x integer, pixel_y integer, inside_share real, rel_x double precision, rel_y double precision)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.parcels_fill_geometry() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- 1 feddan = 4200.83 m2
  new.area_feddan := round((extensions.st_area(new.boundary::extensions.geography) / 4200.83)::numeric, 2);
  new.centroid := extensions.st_pointonsurface(new.boundary);
  new.utm_epsg := private.utm_epsg(extensions.st_x(new.centroid));
  return new;
end;
$$;

CREATE FUNCTION private.person_can_see_parcel(p_profile uuid, p_parcel uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION private.profiles_lock_role_username() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  -- No user id = the server (the manage-person function) or the SQL editor.
  if (select private.person()) is not null
     and (new.role is distinct from old.role or new.username is distinct from old.username) then
    raise exception 'role_or_username_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

CREATE FUNCTION private.report_allowed_m(p_x integer, p_accuracy_m real) RETURNS real
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when p_x is null then 30 else least(15, greatest(5, coalesce(p_accuracy_m, 5))) end::real;
$$;

CREATE FUNCTION private.report_place(p_parcel uuid, p_x integer, p_y integer) RETURNS extensions.geometry
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when p_x is null then p.boundary else
    extensions.st_transform(extensions.st_intersection(
      extensions.st_transform(p.boundary, p.utm_epsg),
      extensions.st_makeenvelope(p_x - 5, p_y - 5, p_x + 5, p_y + 5, p.utm_epsg)), 4326) end
  from public.parcels p
  where p.id = p_parcel;
$$;

CREATE FUNCTION private.role_of(p_profile uuid) RETURNS public.app_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.role from public.profiles p where p.id = p_profile;
$$;

CREATE FUNCTION private.sensor_readings_touch_device() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.devices
     set last_seen_at = greatest(coalesce(last_seen_at, new.measured_at), new.measured_at)
   where id = new.device_id;
  return new;
end;
$$;

CREATE FUNCTION private.utm_epsg(p_lng double precision) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select 32600 + (floor((p_lng + 180) / 6)::integer + 1);
$$;

CREATE FUNCTION public.admin_build_pixels(p_parcel uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return private.build_parcel_pixels(array[p_parcel]);
end;
$$;

CREATE FUNCTION public.admin_cancel_request(p_request uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.admin_create_device(p_parcel uuid, p_name text) RETURNS TABLE(device_id uuid, device_key text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_key text := private.new_device_key();
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Sensor name is empty' using errcode = 'check_violation';
  end if;
  insert into public.devices (parcel_id, name, key_hash, location)
  select p.id, trim(p_name), private.device_key_hash(v_key), p.centroid
  from public.parcels p where p.id = p_parcel
  returning id into device_id;
  if device_id is null then
    raise exception 'Parcel not found';
  end if;
  device_key := v_key;
  return next;
end;
$$;

CREATE FUNCTION public.admin_delete_farm_step(p_farm uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_n integer;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.farms where id = p_farm) then
    return 'done';
  end if;

  -- Model results first, then the 10 m squares, a batch at a time.
  delete from public.pixel_results r
   where (r.run_id, r.parcel_id, r.pixel_x, r.pixel_y) in (
     select x.run_id, x.parcel_id, x.pixel_x, x.pixel_y
     from public.pixel_results x
     join public.parcels pa on pa.id = x.parcel_id
     where pa.farm_id = p_farm
     limit 40000);
  get diagnostics v_n = row_count;
  if v_n > 0 then
    return 'more';
  end if;

  delete from public.parcel_pixels s
   where (s.parcel_id, s.pixel_x, s.pixel_y) in (
     select x.parcel_id, x.pixel_x, x.pixel_y
     from public.parcel_pixels x
     join public.parcels pa on pa.id = x.parcel_id
     where pa.farm_id = p_farm
     limit 40000);
  get diagnostics v_n = row_count;
  if v_n > 0 then
    return 'more';
  end if;

  -- The rest (parcels, statuses, assignments, reports, sensor boxes) is small.
  delete from public.farms where id = p_farm;
  return 'done';
end;
$$;

CREATE FUNCTION public.admin_delete_request(p_request uuid) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_paths text[];
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select coalesce(array_agg(ip.photo_path), '{}')
    into v_paths
  from public.inspection_photos ip
  join public.inspections i on i.id = ip.inspection_id
  where i.request_id = p_request;

  delete from public.report_requests where id = p_request;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_paths;
end;
$$;

CREATE FUNCTION public.admin_get_pictures(p_farm uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.farms where id = p_farm) then
    raise exception 'No such farm' using errcode = 'no_data_found';
  end if;
  insert into public.sat_jobs as j (farm_id) values (p_farm)
  on conflict (farm_id) do update
    set state = 'waiting', tries = 0, busy_until = null, asked_at = now()
    where j.state in ('done', 'failed');      -- already on its way: leave it
  notify work;
end;
$$;

CREATE FUNCTION public.admin_import_farm(p_governorate smallint, p_farm_name text, p_kml_path text, p_parcels jsonb) RETURNS jsonb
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
  where p.farm_id = v_farm and (p.area_feddan is null or p.area_feddan <= 0 or p.area_feddan > 5000)
  limit 1;
  if v_bad is not null then
    raise exception 'Parcel "%" has no usable shape or is too big', v_bad using errcode = 'check_violation';
  end if;

  return jsonb_build_object('farm', v_farm, 'parcels', to_jsonb(v_ids));
end;
$$;

CREATE FUNCTION public.admin_new_device_key(p_device uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_key text := private.new_device_key();
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.devices set key_hash = private.device_key_hash(v_key) where id = p_device;
  if not found then
    raise exception 'Sensor not found';
  end if;
  return v_key;
end;
$$;

CREATE FUNCTION public.admin_request_reports(p_inspector uuid, p_squares jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  select distinct on (s.parcel, s.x, s.y) s.parcel, p_inspector, s.photos, (select private.person()), s.x, s.y
  from (select (e ->> 'parcel')::uuid as parcel, (e ->> 'x')::integer as x, (e ->> 'y')::integer as y,
               (e ->> 'photos')::smallint as photos
        from jsonb_array_elements(p_squares) e) s
  on conflict (parcel_id, inspector_id, pixel_x, pixel_y) where status <> 'approved' do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

CREATE FUNCTION public.admin_review_report(p_report uuid, p_approve boolean, p_reason text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_request uuid;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.inspections
     set review = case when p_approve then 'approved' else 'rejected' end::public.report_review,
         review_note = case when p_approve then null else left(nullif(btrim(p_reason), ''), 300) end,
         reviewed_by = (select private.person()),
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

CREATE FUNCTION public.admin_update_request(p_request uuid, p_photos smallint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.check_inspection_spot(p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real) RETURNS TABLE(distance_m real, allowed_m real, ok boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select d.dist::real, d.allowed, d.dist <= d.allowed
  from (
    select extensions.st_distance(
             extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
             private.report_place(r.parcel_id, r.pixel_x, r.pixel_y)::extensions.geography) as dist,
           private.report_allowed_m(r.pixel_x, p_accuracy_m) as allowed
    from public.report_requests r
    where r.id = p_request
      and ((select private.is_admin())
           or (r.inspector_id = (select private.person()) and private.can_see_parcel(r.parcel_id)))
  ) d;
$$;

CREATE FUNCTION public.parcel_owners(p_farm uuid) RETURNS TABLE(parcel_id uuid, owner_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select pa.id, pr.full_name
  from public.parcels pa
  join public.assignments a
    on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr
    on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  where pa.farm_id = p_farm
    and (select private.my_role()) in ('moderator', 'admin')
    and (select private.can_see_parcel(pa.id))
  order by pa.id, pr.full_name;
$$;

CREATE FUNCTION public.parcel_pixel_map(p_parcel uuid, p_run uuid DEFAULT NULL::uuid) RETURNS TABLE(run_id uuid, pixel_x integer, pixel_y integer, now public.health_state, week_1 public.health_state, week_2 public.health_state, score real, vegetation real, chlorophyll real, water real, salinity real, cause text, cause_week_1 text, cause_week_2 text, centre_lat double precision, centre_lng double precision, square json)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.register_push_token(p_token text, p_platform public.device_platform) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if (select private.my_role()) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$' then
    raise exception 'Not an Expo push token' using errcode = 'check_violation';
  end if;
  insert into public.push_tokens (profile_id, token, platform, last_used_at)
  values ((select private.person()), p_token, p_platform, now())
  on conflict (token) do update
    set profile_id = excluded.profile_id, platform = excluded.platform, last_used_at = now();
end;
$_$;

CREATE FUNCTION public.sat_band(p_run uuid, p_band text, p_light integer[]) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into private.sat_bands (run_id, band, light) values (p_run, p_band, p_light)
  on conflict (run_id, band) do update set light = excluded.light;
$$;

CREATE FUNCTION public.sat_claim() RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  j public.sat_jobs;
  v_monday date := date_trunc('week', now() at time zone 'Africa/Cairo')::date;
  v_from date;
begin
  select * into j from public.sat_jobs
  where state in ('waiting', 'reading') and (busy_until is null or busy_until < now())
  order by asked_at
  limit 1
  for update skip locked;
  if not found then
    return null;
  end if;

  if j.state = 'waiting' then
    -- From the newest week it has (again, in case a clearer picture came), at most 13 weeks back.
    select max(r.week_start) into v_from
    from public.weekly_runs r
    where r.is_published
      and exists (select 1 from public.parcel_status s join public.parcels p on p.id = s.parcel_id
                  where s.run_id = r.id and p.farm_id = j.farm_id);
    v_from := greatest(coalesce(v_from, v_monday - 84), v_monday - 84);
    j.todo := array(select d::date from generate_series(v_from::timestamp, v_monday::timestamp, interval '7 days') d order by d);
    j.weeks_total := cardinality(j.todo);
  end if;

  update public.sat_jobs
     set state = 'reading', todo = j.todo, weeks_total = j.weeks_total, busy_until = now() + interval '3 minutes'
   where farm_id = j.farm_id;
  return json_build_object('farm', j.farm_id, 'weeks', j.todo);
end;
$$;

CREATE FUNCTION public.sat_finish(p_farm uuid) RETURNS integer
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

CREATE FUNCTION public.sat_job_done(p_farm uuid, p_new integer) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.sat_jobs
     set state = 'done', todo = '{}', new_weeks = p_new, tries = 0, busy_until = null, finished_at = now()
   where farm_id = p_farm;
$$;

CREATE FUNCTION public.sat_job_failed(p_farm uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.sat_jobs
     set tries = tries + 1,
         state = case when tries + 1 >= 6 then 'failed' else state end,
         busy_until = case when tries + 1 >= 6 then null else now() + interval '1 minute' end,
         finished_at = case when tries + 1 >= 6 then now() else finished_at end
   where farm_id = p_farm;
$$;

CREATE FUNCTION public.sat_next_round(p_farm uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.sat_jobs set busy_until = null where farm_id = p_farm;
  notify work;
end;
$$;

CREATE FUNCTION public.sat_squares(p_farm uuid) RETURNS json
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.sat_start(p_farm uuid, p_picture date, p_ground integer[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

CREATE FUNCTION public.sat_store(p_run uuid, p_parcels uuid[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    SET enable_nestloop TO 'off'
    AS $$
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

CREATE FUNCTION public.sat_week_done(p_farm uuid, p_week date) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.sat_jobs
     set todo = array_remove(todo, p_week), tries = 0, busy_until = now() + interval '3 minutes'
   where farm_id = p_farm;
$$;

CREATE FUNCTION public.submit_report(p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real, p_crop smallint, p_second_crop smallint, p_note text, p_photos text[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := (select private.person());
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
       or not exists (select 1 from private.files f where f.path = x.path and f.owner_id = v_uid)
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

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE private.model_inputs (
    run_id uuid NOT NULL,
    parcel_id uuid NOT NULL,
    pixel_x integer NOT NULL,
    pixel_y integer NOT NULL,
    pixel_coverage_pct real NOT NULL,
    is_pure_s2 boolean NOT NULL,
    is_clear boolean NOT NULL,
    b2 real,
    b3 real,
    b4 real,
    b5 real,
    b6 real,
    b7 real,
    b8 real,
    b8a real,
    b11 real,
    b12 real,
    ndvi real,
    msavi real,
    ndre real,
    ndre_8a real,
    cire real,
    ndmi real,
    bsi real,
    si_proxy real,
    dndvi_15d real,
    dndre_15d real,
    dndmi_15d real
);

CREATE TABLE private.sat_bands (
    run_id uuid NOT NULL,
    band text NOT NULL,
    light integer[] NOT NULL
);

CREATE TABLE public.alerts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    parcel_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    kind public.alert_kind NOT NULL,
    status public.health_state NOT NULL,
    main_cause text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone
);

CREATE TABLE public.assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    farm_id uuid NOT NULL,
    parcel_id uuid,
    assigned_by uuid DEFAULT private.person(),
    assigned_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.crops (
    id smallint NOT NULL,
    name_en text NOT NULL,
    name_ar text NOT NULL
);

ALTER TABLE public.crops ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.crops_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.devices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    parcel_id uuid NOT NULL,
    name text NOT NULL,
    key_hash text NOT NULL,
    location extensions.geometry(Point,4326),
    is_active boolean DEFAULT true NOT NULL,
    last_seen_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.farms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    governorate_id smallint NOT NULL,
    name text NOT NULL,
    kml_path text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.governorates (
    id smallint NOT NULL,
    name_en text NOT NULL,
    name_ar text NOT NULL
);

ALTER TABLE public.governorates ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.governorates_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.inspection_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    inspection_id uuid NOT NULL,
    photo_path text NOT NULL,
    "position" smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT inspection_photos_position_check CHECK ((("position" >= 1) AND ("position" <= 10)))
);

CREATE TABLE public.inspections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    parcel_id uuid NOT NULL,
    inspector_id uuid DEFAULT private.person() NOT NULL,
    collector_role public.app_role,
    location extensions.geometry(Point,4326) NOT NULL,
    gps_accuracy_m real NOT NULL,
    photo_date timestamp with time zone NOT NULL,
    note text,
    is_mixed_parcel boolean DEFAULT false NOT NULL,
    kml_block text,
    distance_to_parcel_m real,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    request_id uuid,
    crop_id smallint,
    second_crop_id smallint,
    review public.report_review,
    review_note text,
    CONSTRAINT inspections_gps_accuracy_m_check CHECK ((gps_accuracy_m >= (0)::double precision)),
    CONSTRAINT inspections_note_length CHECK ((char_length(note) <= 500)),
    CONSTRAINT inspections_review_note_check CHECK ((char_length(review_note) <= 300)),
    CONSTRAINT inspections_second_crop_check CHECK (((second_crop_id IS NULL) OR (is_mixed_parcel AND (crop_id IS NOT NULL) AND (second_crop_id <> crop_id))))
);

CREATE TABLE public.parcels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    farm_id uuid NOT NULL,
    name text NOT NULL,
    crop_id smallint,
    boundary extensions.geometry(MultiPolygon,4326) NOT NULL,
    area_feddan numeric(10,2),
    centroid extensions.geometry(Point,4326),
    utm_epsg integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    full_name text NOT NULL,
    role public.app_role NOT NULL,
    phone text,
    language text DEFAULT 'en'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    username text NOT NULL,
    CONSTRAINT profiles_language_check CHECK ((language = ANY (ARRAY['en'::text, 'ar'::text]))),
    CONSTRAINT profiles_username_format CHECK ((username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'::text))
);

CREATE TABLE public.report_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    parcel_id uuid NOT NULL,
    inspector_id uuid NOT NULL,
    photos_needed smallint NOT NULL,
    status public.request_status DEFAULT 'waiting'::public.request_status NOT NULL,
    requested_by uuid DEFAULT private.person(),
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    pixel_x integer,
    pixel_y integer,
    CONSTRAINT report_requests_photos_needed_check CHECK (((photos_needed >= 1) AND (photos_needed <= 10))),
    CONSTRAINT report_requests_square_whole CHECK (((pixel_x IS NULL) = (pixel_y IS NULL)))
);

CREATE VIEW public.inspection_list WITH (security_invoker='true') AS
 SELECT i.id,
    i.request_id,
    i.parcel_id,
    pa.name AS parcel_name,
    pa.farm_id,
    f.name AS farm_name,
    i.inspector_id,
    pr.full_name AS inspector_name,
    i.photo_date,
    i.gps_accuracy_m,
    i.distance_to_parcel_m,
    extensions.st_y(i.location) AS lat,
    extensions.st_x(i.location) AS lng,
    i.crop_id,
    i.second_crop_id,
    pa.crop_id AS recorded_crop_id,
    i.is_mixed_parcel,
    i.note,
    i.review,
    i.review_note,
    i.reviewed_by,
    i.reviewed_at,
    i.created_at,
    ARRAY( SELECT ip.photo_path
           FROM public.inspection_photos ip
          WHERE (ip.inspection_id = i.id)
          ORDER BY ip."position") AS photo_paths,
    (rq.pixel_x IS NOT NULL) AS for_square
   FROM ((((public.inspections i
     JOIN public.parcels pa ON ((pa.id = i.parcel_id)))
     JOIN public.farms f ON ((f.id = pa.farm_id)))
     LEFT JOIN public.profiles pr ON ((pr.id = i.inspector_id)))
     LEFT JOIN public.report_requests rq ON ((rq.id = i.request_id)));

CREATE TABLE public.name_fixes (
    ar text NOT NULL,
    en text NOT NULL,
    updated_by uuid DEFAULT private.person(),
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT name_fixes_ar_check CHECK (((length(ar) >= 1) AND (length(ar) <= 120))),
    CONSTRAINT name_fixes_en_check CHECK (((length(btrim(en)) >= 1) AND (length(btrim(en)) <= 120)))
);

CREATE TABLE public.parcel_status (
    run_id uuid NOT NULL,
    parcel_id uuid NOT NULL,
    horizon public.horizon NOT NULL,
    status public.health_state NOT NULL,
    no_data_share real,
    main_cause text,
    pixel_count integer NOT NULL,
    score real,
    vegetation real,
    chlorophyll real,
    water real,
    salinity real,
    CONSTRAINT parcel_status_chlorophyll_check CHECK (((chlorophyll >= (0)::double precision) AND (chlorophyll <= (100)::double precision))),
    CONSTRAINT parcel_status_salinity_check CHECK (((salinity >= (0)::double precision) AND (salinity <= (100)::double precision))),
    CONSTRAINT parcel_status_score_check CHECK (((score >= (0)::double precision) AND (score <= (100)::double precision))),
    CONSTRAINT parcel_status_vegetation_check CHECK (((vegetation >= (0)::double precision) AND (vegetation <= (100)::double precision))),
    CONSTRAINT parcel_status_water_check CHECK (((water >= (0)::double precision) AND (water <= (100)::double precision)))
);

CREATE TABLE public.weekly_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    week_start date NOT NULL,
    picture_date date,
    source public.run_source NOT NULL,
    model_version text,
    is_published boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    farm_id uuid
);

CREATE VIEW public.parcel_latest_status WITH (security_invoker='true') AS
 SELECT DISTINCT ON (s.parcel_id, s.horizon) s.parcel_id,
    s.horizon,
    s.run_id,
    s.status,
    s.main_cause,
    s.score,
    s.vegetation,
    s.chlorophyll,
    s.water,
    s.salinity,
    r.week_start,
    r.picture_date,
    r.source
   FROM (public.parcel_status s
     JOIN public.weekly_runs r ON ((r.id = s.run_id)))
  WHERE r.is_published
  ORDER BY s.parcel_id, s.horizon, r.week_start DESC, r.created_at DESC;

CREATE TABLE public.parcel_pixels (
    parcel_id uuid NOT NULL,
    pixel_x integer NOT NULL,
    pixel_y integer NOT NULL,
    inside_share real NOT NULL,
    CONSTRAINT parcel_pixels_inside_share_check CHECK (((inside_share >= (0.25)::double precision) AND (inside_share <= (1)::double precision)))
);

CREATE VIEW public.parcel_shapes WITH (security_invoker='true') AS
 SELECT p.id,
    p.farm_id,
    p.name,
    p.crop_id,
    c.name_en AS crop_en,
    c.name_ar AS crop_ar,
    p.area_feddan,
    (extensions.st_asgeojson(p.boundary))::json AS boundary,
    extensions.st_y(p.centroid) AS centre_lat,
    extensions.st_x(p.centroid) AS centre_lng
   FROM (public.parcels p
     LEFT JOIN public.crops c ON ((c.id = p.crop_id)));

CREATE TABLE public.pixel_results (
    run_id uuid NOT NULL,
    parcel_id uuid NOT NULL,
    pixel_x integer NOT NULL,
    pixel_y integer NOT NULL,
    now public.health_state NOT NULL,
    week_1 public.health_state,
    week_2 public.health_state,
    conf_now real,
    conf_week_1 real,
    conf_week_2 real,
    score real,
    vegetation real,
    chlorophyll real,
    water real,
    salinity real,
    cause text,
    cause_week_1 text,
    cause_week_2 text,
    CONSTRAINT pixel_results_cause_check CHECK ((cause = ANY (ARRAY['vegetation'::text, 'chlorophyll'::text, 'water'::text, 'salinity'::text]))),
    CONSTRAINT pixel_results_cause_week_1_check CHECK ((cause_week_1 = ANY (ARRAY['vegetation'::text, 'chlorophyll'::text, 'water'::text, 'salinity'::text]))),
    CONSTRAINT pixel_results_cause_week_2_check CHECK ((cause_week_2 = ANY (ARRAY['vegetation'::text, 'chlorophyll'::text, 'water'::text, 'salinity'::text]))),
    CONSTRAINT pixel_results_chlorophyll_check CHECK (((chlorophyll >= (0)::double precision) AND (chlorophyll <= (100)::double precision))),
    CONSTRAINT pixel_results_conf_now_check CHECK (((conf_now >= (0)::double precision) AND (conf_now <= (1)::double precision))),
    CONSTRAINT pixel_results_conf_week_1_check CHECK (((conf_week_1 >= (0)::double precision) AND (conf_week_1 <= (1)::double precision))),
    CONSTRAINT pixel_results_conf_week_2_check CHECK (((conf_week_2 >= (0)::double precision) AND (conf_week_2 <= (1)::double precision))),
    CONSTRAINT pixel_results_salinity_check CHECK (((salinity >= (0)::double precision) AND (salinity <= (100)::double precision))),
    CONSTRAINT pixel_results_score_check CHECK (((score >= (0)::double precision) AND (score <= (100)::double precision))),
    CONSTRAINT pixel_results_vegetation_check CHECK (((vegetation >= (0)::double precision) AND (vegetation <= (100)::double precision))),
    CONSTRAINT pixel_results_water_check CHECK (((water >= (0)::double precision) AND (water <= (100)::double precision)))
);

CREATE TABLE public.push_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid DEFAULT private.person() NOT NULL,
    token text NOT NULL,
    platform public.device_platform NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);

CREATE VIEW public.report_request_list WITH (security_invoker='true') AS
 SELECT r.id,
    r.parcel_id,
    pa.name AS parcel_name,
    pa.farm_id,
    f.name AS farm_name,
    r.inspector_id,
    pr.full_name AS inspector_name,
    r.photos_needed,
    r.status,
    r.requested_at,
    last.id AS last_report_id,
    last.review_note AS last_review_note,
    last.created_at AS last_sent_at,
        CASE
            WHEN (r.pixel_x IS NOT NULL) THEN (extensions.st_asgeojson(extensions.st_transform(extensions.st_intersection(extensions.st_transform(pa.boundary, pa.utm_epsg), extensions.st_makeenvelope(((r.pixel_x - 5))::double precision, ((r.pixel_y - 5))::double precision, ((r.pixel_x + 5))::double precision, ((r.pixel_y + 5))::double precision, pa.utm_epsg)), 4326), 7))::json
            ELSE NULL::json
        END AS square,
    r.pixel_x,
    r.pixel_y
   FROM ((((public.report_requests r
     JOIN public.parcels pa ON ((pa.id = r.parcel_id)))
     JOIN public.farms f ON ((f.id = pa.farm_id)))
     LEFT JOIN public.profiles pr ON ((pr.id = r.inspector_id)))
     LEFT JOIN LATERAL ( SELECT i.id,
            i.review_note,
            i.created_at
           FROM public.inspections i
          WHERE (i.request_id = r.id)
          ORDER BY i.created_at DESC
         LIMIT 1) last ON (true));

CREATE TABLE public.sat_jobs (
    farm_id uuid NOT NULL,
    state text DEFAULT 'waiting'::text NOT NULL,
    todo date[] DEFAULT '{}'::date[] NOT NULL,
    weeks_total integer DEFAULT 0 NOT NULL,
    new_weeks integer,
    tries integer DEFAULT 0 NOT NULL,
    busy_until timestamp with time zone,
    asked_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT sat_jobs_state_check CHECK ((state = ANY (ARRAY['waiting'::text, 'reading'::text, 'done'::text, 'failed'::text])))
);

CREATE TABLE public.sensor_readings (
    id bigint NOT NULL,
    device_id uuid NOT NULL,
    measured_at timestamp with time zone DEFAULT now() NOT NULL,
    soil_moisture_pct real,
    air_temp_c real,
    air_humidity_pct real,
    battery_v real,
    CONSTRAINT sensor_readings_air_humidity_pct_check CHECK (((air_humidity_pct >= (0)::double precision) AND (air_humidity_pct <= (100)::double precision))),
    CONSTRAINT sensor_readings_air_temp_c_check CHECK (((air_temp_c >= ('-40'::integer)::double precision) AND (air_temp_c <= (80)::double precision))),
    CONSTRAINT sensor_readings_battery_v_check CHECK (((battery_v >= (0)::double precision) AND (battery_v <= (10)::double precision))),
    CONSTRAINT sensor_readings_soil_moisture_pct_check CHECK (((soil_moisture_pct >= (0)::double precision) AND (soil_moisture_pct <= (100)::double precision)))
);

ALTER TABLE public.sensor_readings ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.sensor_readings_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE ONLY private.model_inputs
    ADD CONSTRAINT model_inputs_pkey PRIMARY KEY (run_id, parcel_id, pixel_x, pixel_y);

ALTER TABLE ONLY private.sat_bands
    ADD CONSTRAINT sat_bands_pkey PRIMARY KEY (run_id, band);

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_run_id_parcel_id_owner_id_kind_key UNIQUE (run_id, parcel_id, owner_id, kind);

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_profile_id_farm_id_parcel_id_key UNIQUE NULLS NOT DISTINCT (profile_id, farm_id, parcel_id);

ALTER TABLE ONLY public.crops
    ADD CONSTRAINT crops_name_en_key UNIQUE (name_en);

ALTER TABLE ONLY public.crops
    ADD CONSTRAINT crops_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.farms
    ADD CONSTRAINT farms_governorate_id_name_key UNIQUE (governorate_id, name);

ALTER TABLE ONLY public.farms
    ADD CONSTRAINT farms_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.governorates
    ADD CONSTRAINT governorates_name_en_key UNIQUE (name_en);

ALTER TABLE ONLY public.governorates
    ADD CONSTRAINT governorates_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.inspection_photos
    ADD CONSTRAINT inspection_photos_inspection_id_position_key UNIQUE (inspection_id, "position");

ALTER TABLE ONLY public.inspection_photos
    ADD CONSTRAINT inspection_photos_photo_path_key UNIQUE (photo_path);

ALTER TABLE ONLY public.inspection_photos
    ADD CONSTRAINT inspection_photos_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.name_fixes
    ADD CONSTRAINT name_fixes_pkey PRIMARY KEY (ar);

ALTER TABLE ONLY public.parcel_pixels
    ADD CONSTRAINT parcel_pixels_pkey PRIMARY KEY (parcel_id, pixel_x, pixel_y);

ALTER TABLE ONLY public.parcel_status
    ADD CONSTRAINT parcel_status_pkey PRIMARY KEY (run_id, parcel_id, horizon);

ALTER TABLE ONLY public.parcels
    ADD CONSTRAINT parcels_farm_id_name_key UNIQUE (farm_id, name);

ALTER TABLE ONLY public.parcels
    ADD CONSTRAINT parcels_id_farm_id_key UNIQUE (id, farm_id);

ALTER TABLE ONLY public.parcels
    ADD CONSTRAINT parcels_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pixel_results
    ADD CONSTRAINT pixel_results_pkey PRIMARY KEY (run_id, parcel_id, pixel_x, pixel_y);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_username_key UNIQUE (username);

ALTER TABLE ONLY public.push_tokens
    ADD CONSTRAINT push_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.push_tokens
    ADD CONSTRAINT push_tokens_token_key UNIQUE (token);

ALTER TABLE ONLY public.report_requests
    ADD CONSTRAINT report_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.sat_jobs
    ADD CONSTRAINT sat_jobs_pkey PRIMARY KEY (farm_id);

ALTER TABLE ONLY public.sensor_readings
    ADD CONSTRAINT sensor_readings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.weekly_runs
    ADD CONSTRAINT weekly_runs_pkey PRIMARY KEY (id);

CREATE INDEX model_inputs_parcel_idx ON private.model_inputs USING btree (parcel_id, pixel_x, pixel_y);

CREATE INDEX alerts_owner_idx ON public.alerts USING btree (owner_id, created_at DESC);

CREATE INDEX alerts_parcel_idx ON public.alerts USING btree (parcel_id);

CREATE INDEX assignments_farm_idx ON public.assignments USING btree (farm_id);

CREATE INDEX assignments_parcel_idx ON public.assignments USING btree (parcel_id);

CREATE INDEX assignments_profile_idx ON public.assignments USING btree (profile_id);

CREATE INDEX devices_key_hash_idx ON public.devices USING btree (key_hash);

CREATE INDEX devices_parcel_idx ON public.devices USING btree (parcel_id);

CREATE INDEX inspections_crop_idx ON public.inspections USING btree (crop_id);

CREATE INDEX inspections_inspector_idx ON public.inspections USING btree (inspector_id);

CREATE INDEX inspections_parcel_idx ON public.inspections USING btree (parcel_id, photo_date DESC);

CREATE INDEX inspections_request_idx ON public.inspections USING btree (request_id);

CREATE INDEX inspections_second_crop_idx ON public.inspections USING btree (second_crop_id);

CREATE INDEX parcel_status_parcel_idx ON public.parcel_status USING btree (parcel_id);

CREATE INDEX parcels_boundary_idx ON public.parcels USING gist (boundary);

CREATE INDEX parcels_crop_idx ON public.parcels USING btree (crop_id);

CREATE INDEX parcels_farm_idx ON public.parcels USING btree (farm_id);

CREATE INDEX pixel_results_parcel_idx ON public.pixel_results USING btree (parcel_id, run_id);

CREATE INDEX push_tokens_profile_idx ON public.push_tokens USING btree (profile_id);

CREATE INDEX report_requests_inspector_idx ON public.report_requests USING btree (inspector_id);

CREATE UNIQUE INDEX report_requests_one_open ON public.report_requests USING btree (parcel_id, inspector_id, pixel_x, pixel_y) NULLS NOT DISTINCT WHERE (status <> 'approved'::public.request_status);

CREATE INDEX report_requests_parcel_idx ON public.report_requests USING btree (parcel_id);

CREATE INDEX report_requests_requested_by_idx ON public.report_requests USING btree (requested_by);

CREATE INDEX report_requests_square_idx ON public.report_requests USING btree (parcel_id, pixel_x, pixel_y);

CREATE INDEX sensor_readings_device_time_idx ON public.sensor_readings USING btree (device_id, measured_at DESC);

CREATE INDEX weekly_runs_farm_idx ON public.weekly_runs USING btree (farm_id, week_start DESC);

CREATE INDEX weekly_runs_week_idx ON public.weekly_runs USING btree (week_start DESC);

CREATE TRIGGER alerts_push AFTER INSERT ON public.alerts REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION private.alerts_push();

CREATE TRIGGER assignments_make_alerts AFTER INSERT ON public.assignments FOR EACH ROW EXECUTE FUNCTION private.assignments_make_alerts();

CREATE TRIGGER inspections_check_location BEFORE INSERT OR UPDATE OF location, parcel_id, gps_accuracy_m, photo_date ON public.inspections FOR EACH ROW EXECUTE FUNCTION private.inspections_check_location();

CREATE TRIGGER parcels_fill_geometry BEFORE INSERT OR UPDATE OF boundary ON public.parcels FOR EACH ROW EXECUTE FUNCTION private.parcels_fill_geometry();

CREATE TRIGGER profiles_lock_role_username BEFORE UPDATE OF role, username ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.profiles_lock_role_username();

CREATE TRIGGER sensor_readings_touch_device AFTER INSERT ON public.sensor_readings FOR EACH ROW EXECUTE FUNCTION private.sensor_readings_touch_device();

ALTER TABLE ONLY private.model_inputs
    ADD CONSTRAINT model_inputs_parcel_id_pixel_x_pixel_y_fkey FOREIGN KEY (parcel_id, pixel_x, pixel_y) REFERENCES public.parcel_pixels(parcel_id, pixel_x, pixel_y) ON DELETE CASCADE;

ALTER TABLE ONLY private.model_inputs
    ADD CONSTRAINT model_inputs_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.weekly_runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY private.sat_bands
    ADD CONSTRAINT sat_bands_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.weekly_runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.weekly_runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_farm_id_fkey FOREIGN KEY (farm_id) REFERENCES public.farms(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_parcel_id_farm_id_fkey FOREIGN KEY (parcel_id, farm_id) REFERENCES public.parcels(id, farm_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.farms
    ADD CONSTRAINT farms_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.farms
    ADD CONSTRAINT farms_governorate_id_fkey FOREIGN KEY (governorate_id) REFERENCES public.governorates(id);

ALTER TABLE ONLY public.inspection_photos
    ADD CONSTRAINT inspection_photos_inspection_id_fkey FOREIGN KEY (inspection_id) REFERENCES public.inspections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_crop_id_fkey FOREIGN KEY (crop_id) REFERENCES public.crops(id);

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_inspector_id_fkey FOREIGN KEY (inspector_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.report_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_second_crop_id_fkey FOREIGN KEY (second_crop_id) REFERENCES public.crops(id);

ALTER TABLE ONLY public.inspections
    ADD CONSTRAINT inspections_verified_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.name_fixes
    ADD CONSTRAINT name_fixes_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.parcel_pixels
    ADD CONSTRAINT parcel_pixels_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.parcel_status
    ADD CONSTRAINT parcel_status_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.parcel_status
    ADD CONSTRAINT parcel_status_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.weekly_runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.parcels
    ADD CONSTRAINT parcels_crop_id_fkey FOREIGN KEY (crop_id) REFERENCES public.crops(id);

ALTER TABLE ONLY public.parcels
    ADD CONSTRAINT parcels_farm_id_fkey FOREIGN KEY (farm_id) REFERENCES public.farms(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pixel_results
    ADD CONSTRAINT pixel_results_parcel_id_pixel_x_pixel_y_fkey FOREIGN KEY (parcel_id, pixel_x, pixel_y) REFERENCES public.parcel_pixels(parcel_id, pixel_x, pixel_y) ON DELETE CASCADE;

ALTER TABLE ONLY public.pixel_results
    ADD CONSTRAINT pixel_results_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.weekly_runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES login."user"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.push_tokens
    ADD CONSTRAINT push_tokens_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.report_requests
    ADD CONSTRAINT report_requests_inspector_id_fkey FOREIGN KEY (inspector_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.report_requests
    ADD CONSTRAINT report_requests_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.report_requests
    ADD CONSTRAINT report_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.report_requests
    ADD CONSTRAINT report_requests_square_fkey FOREIGN KEY (parcel_id, pixel_x, pixel_y) REFERENCES public.parcel_pixels(parcel_id, pixel_x, pixel_y) ON DELETE SET NULL (pixel_x, pixel_y);

ALTER TABLE ONLY public.sat_jobs
    ADD CONSTRAINT sat_jobs_farm_id_fkey FOREIGN KEY (farm_id) REFERENCES public.farms(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.sensor_readings
    ADD CONSTRAINT sensor_readings_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.devices(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.weekly_runs
    ADD CONSTRAINT weekly_runs_farm_id_fkey FOREIGN KEY (farm_id) REFERENCES public.farms(id) ON DELETE CASCADE;

ALTER TABLE private.model_inputs ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.sat_bands ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY alerts_mark_read ON public.alerts FOR UPDATE TO person USING (((owner_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL))) WITH CHECK ((owner_id = ( SELECT private.person() AS person)));

CREATE POLICY alerts_read ON public.alerts FOR SELECT TO person USING ((((owner_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL)) OR ( SELECT private.is_admin() AS is_admin)));

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY assignments_delete ON public.assignments FOR DELETE TO person USING ((( SELECT private.is_admin() AS is_admin) OR (private.moderates_parcel(farm_id, parcel_id) AND (private.role_of(profile_id) = ANY (ARRAY['farm_owner'::public.app_role, 'inspector'::public.app_role])))));

CREATE POLICY assignments_insert ON public.assignments FOR INSERT TO person WITH CHECK (((assigned_by = ( SELECT private.person() AS person)) AND ((private.role_of(profile_id) <> 'farm_owner'::public.app_role) OR (parcel_id IS NOT NULL)) AND (( SELECT private.is_admin() AS is_admin) OR (private.moderates_parcel(farm_id, parcel_id) AND (private.role_of(profile_id) = ANY (ARRAY['farm_owner'::public.app_role, 'inspector'::public.app_role]))))));

CREATE POLICY assignments_read ON public.assignments FOR SELECT TO person USING ((((profile_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL)) OR ( SELECT private.is_admin() AS is_admin) OR private.moderates_parcel(farm_id, parcel_id)));

ALTER TABLE public.crops ENABLE ROW LEVEL SECURITY;

CREATE POLICY crops_admin_delete ON public.crops FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY crops_admin_insert ON public.crops FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY crops_admin_update ON public.crops FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY crops_read ON public.crops FOR SELECT TO person USING (true);

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;

CREATE POLICY devices_admin_delete ON public.devices FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY devices_admin_update ON public.devices FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY devices_read ON public.devices FOR SELECT TO person USING (private.can_see_parcel(parcel_id));

ALTER TABLE public.farms ENABLE ROW LEVEL SECURITY;

CREATE POLICY farms_admin_delete ON public.farms FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY farms_admin_insert ON public.farms FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY farms_admin_update ON public.farms FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY farms_read ON public.farms FOR SELECT TO person USING (private.can_see_farm(id));

ALTER TABLE public.governorates ENABLE ROW LEVEL SECURITY;

CREATE POLICY governorates_admin_delete ON public.governorates FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY governorates_admin_insert ON public.governorates FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY governorates_admin_update ON public.governorates FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY governorates_read ON public.governorates FOR SELECT TO person USING (true);

ALTER TABLE public.inspection_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY inspection_photos_read ON public.inspection_photos FOR SELECT TO person USING ((EXISTS ( SELECT 1
   FROM public.inspections i
  WHERE (i.id = inspection_photos.inspection_id))));

ALTER TABLE public.inspections ENABLE ROW LEVEL SECURITY;

CREATE POLICY inspections_admin_delete ON public.inspections FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY inspections_read ON public.inspections FOR SELECT TO person USING ((( SELECT private.is_admin() AS is_admin) OR ((inspector_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL)) OR ((( SELECT private.my_role() AS my_role) = 'moderator'::public.app_role) AND private.can_see_parcel(parcel_id))));

ALTER TABLE public.name_fixes ENABLE ROW LEVEL SECURITY;

CREATE POLICY name_fixes_admin_delete ON public.name_fixes FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY name_fixes_admin_insert ON public.name_fixes FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY name_fixes_admin_update ON public.name_fixes FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY name_fixes_read ON public.name_fixes FOR SELECT TO person USING (true);

ALTER TABLE public.parcel_pixels ENABLE ROW LEVEL SECURITY;

CREATE POLICY parcel_pixels_read ON public.parcel_pixels FOR SELECT TO person USING (private.can_see_parcel(parcel_id));

ALTER TABLE public.parcel_status ENABLE ROW LEVEL SECURITY;

CREATE POLICY parcel_status_read ON public.parcel_status FOR SELECT TO person USING ((private.can_see_parcel(parcel_id) AND (EXISTS ( SELECT 1
   FROM public.weekly_runs r
  WHERE (r.id = parcel_status.run_id)))));

ALTER TABLE public.parcels ENABLE ROW LEVEL SECURITY;

CREATE POLICY parcels_admin_delete ON public.parcels FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY parcels_admin_insert ON public.parcels FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY parcels_admin_update ON public.parcels FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY parcels_read ON public.parcels FOR SELECT TO person USING (private.can_see_parcel(id));

ALTER TABLE public.pixel_results ENABLE ROW LEVEL SECURITY;

CREATE POLICY pixel_results_read ON public.pixel_results FOR SELECT TO person USING ((private.can_see_parcel(parcel_id) AND (EXISTS ( SELECT 1
   FROM public.weekly_runs r
  WHERE (r.id = pixel_results.run_id)))));

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_admin_delete ON public.profiles FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY profiles_admin_insert ON public.profiles FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY profiles_admin_update ON public.profiles FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY profiles_read ON public.profiles FOR SELECT TO person USING (private.can_see_profile(id));

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY push_tokens_delete ON public.push_tokens FOR DELETE TO person USING ((profile_id = ( SELECT private.person() AS person)));

CREATE POLICY push_tokens_insert ON public.push_tokens FOR INSERT TO person WITH CHECK (((profile_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL)));

CREATE POLICY push_tokens_read ON public.push_tokens FOR SELECT TO person USING (((profile_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL)));

CREATE POLICY push_tokens_update ON public.push_tokens FOR UPDATE TO person USING ((profile_id = ( SELECT private.person() AS person))) WITH CHECK ((profile_id = ( SELECT private.person() AS person)));

ALTER TABLE public.report_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY report_requests_read ON public.report_requests FOR SELECT TO person USING ((( SELECT private.is_admin() AS is_admin) OR ((inspector_id = ( SELECT private.person() AS person)) AND (( SELECT private.my_role() AS my_role) IS NOT NULL)) OR ((( SELECT private.my_role() AS my_role) = 'moderator'::public.app_role) AND private.can_see_parcel(parcel_id))));

ALTER TABLE public.sat_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY sat_jobs_admin_read ON public.sat_jobs FOR SELECT TO person USING (( SELECT private.is_admin() AS is_admin));

ALTER TABLE public.sensor_readings ENABLE ROW LEVEL SECURITY;

CREATE POLICY sensor_readings_read ON public.sensor_readings FOR SELECT TO person USING ((EXISTS ( SELECT 1
   FROM public.devices d
  WHERE ((d.id = sensor_readings.device_id) AND private.can_see_parcel(d.parcel_id)))));

ALTER TABLE public.weekly_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY weekly_runs_admin_delete ON public.weekly_runs FOR DELETE TO person USING (( SELECT private.is_admin() AS is_admin));

CREATE POLICY weekly_runs_admin_insert ON public.weekly_runs FOR INSERT TO person WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY weekly_runs_admin_update ON public.weekly_runs FOR UPDATE TO person USING (( SELECT private.is_admin() AS is_admin)) WITH CHECK (( SELECT private.is_admin() AS is_admin));

CREATE POLICY weekly_runs_read ON public.weekly_runs FOR SELECT TO person USING ((is_published OR ( SELECT private.is_admin() AS is_admin)));

GRANT USAGE ON SCHEMA private TO person;

GRANT USAGE ON SCHEMA public TO person;

REVOKE ALL ON FUNCTION private.alerts_push() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.assignments_make_alerts() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.build_parcel_pixels(p_parcels uuid[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.can_see_farm(p_farm uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_see_farm(p_farm uuid) TO person;

REVOKE ALL ON FUNCTION private.can_see_parcel(p_parcel uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_see_parcel(p_parcel uuid) TO person;

REVOKE ALL ON FUNCTION private.can_see_profile(p_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.can_see_profile(p_profile uuid) TO person;

REVOKE ALL ON FUNCTION private.device_key_hash(p_key text) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.inspections_check_location() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_admin() TO person;

REVOKE ALL ON FUNCTION private.load_model_run(p_farm uuid, p_picture date, p_model text, p_parcels jsonb, p_sections jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.make_parcel_alerts(p_run uuid, p_parcels uuid[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.model_double(p_run uuid, p_parcels uuid[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.model_rule(p_ndvi double precision, p_msavi double precision, p_ndre double precision, p_ndmi double precision, p_si double precision, p_dndvi double precision, p_dndre double precision, p_dndmi double precision) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.moderates_parcel(p_farm uuid, p_parcel uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.moderates_parcel(p_farm uuid, p_parcel uuid) TO person;

REVOKE ALL ON FUNCTION private.my_role() FROM PUBLIC;
GRANT ALL ON FUNCTION private.my_role() TO person;

REVOKE ALL ON FUNCTION private.new_device_key() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.parcel_grid(p_parcels uuid[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.parcels_fill_geometry() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.person_can_see_parcel(p_profile uuid, p_parcel uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.profiles_lock_role_username() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.report_allowed_m(p_x integer, p_accuracy_m real) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.report_place(p_parcel uuid, p_x integer, p_y integer) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.role_of(p_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.role_of(p_profile uuid) TO person;

REVOKE ALL ON FUNCTION private.sensor_readings_touch_device() FROM PUBLIC;

REVOKE ALL ON FUNCTION private.utm_epsg(p_lng double precision) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.admin_build_pixels(p_parcel uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_build_pixels(p_parcel uuid) TO person;

REVOKE ALL ON FUNCTION public.admin_cancel_request(p_request uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_cancel_request(p_request uuid) TO person;

REVOKE ALL ON FUNCTION public.admin_create_device(p_parcel uuid, p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_create_device(p_parcel uuid, p_name text) TO person;

REVOKE ALL ON FUNCTION public.admin_delete_farm_step(p_farm uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_delete_farm_step(p_farm uuid) TO person;

REVOKE ALL ON FUNCTION public.admin_delete_request(p_request uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_delete_request(p_request uuid) TO person;

REVOKE ALL ON FUNCTION public.admin_get_pictures(p_farm uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_get_pictures(p_farm uuid) TO person;

REVOKE ALL ON FUNCTION public.admin_import_farm(p_governorate smallint, p_farm_name text, p_kml_path text, p_parcels jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_import_farm(p_governorate smallint, p_farm_name text, p_kml_path text, p_parcels jsonb) TO person;

REVOKE ALL ON FUNCTION public.admin_new_device_key(p_device uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_new_device_key(p_device uuid) TO person;

REVOKE ALL ON FUNCTION public.admin_request_reports(p_inspector uuid, p_squares jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_request_reports(p_inspector uuid, p_squares jsonb) TO person;

REVOKE ALL ON FUNCTION public.admin_review_report(p_report uuid, p_approve boolean, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_review_report(p_report uuid, p_approve boolean, p_reason text) TO person;

REVOKE ALL ON FUNCTION public.admin_update_request(p_request uuid, p_photos smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_update_request(p_request uuid, p_photos smallint) TO person;

REVOKE ALL ON FUNCTION public.check_inspection_spot(p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real) FROM PUBLIC;
GRANT ALL ON FUNCTION public.check_inspection_spot(p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real) TO person;

REVOKE ALL ON FUNCTION public.parcel_owners(p_farm uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.parcel_owners(p_farm uuid) TO person;

REVOKE ALL ON FUNCTION public.parcel_pixel_map(p_parcel uuid, p_run uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.parcel_pixel_map(p_parcel uuid, p_run uuid) TO person;

REVOKE ALL ON FUNCTION public.register_push_token(p_token text, p_platform public.device_platform) FROM PUBLIC;
GRANT ALL ON FUNCTION public.register_push_token(p_token text, p_platform public.device_platform) TO person;

REVOKE ALL ON FUNCTION public.sat_band(p_run uuid, p_band text, p_light integer[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_claim() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_finish(p_farm uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_job_done(p_farm uuid, p_new integer) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_job_failed(p_farm uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_next_round(p_farm uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_squares(p_farm uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_start(p_farm uuid, p_picture date, p_ground integer[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_store(p_run uuid, p_parcels uuid[]) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sat_week_done(p_farm uuid, p_week date) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.submit_report(p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real, p_crop smallint, p_second_crop smallint, p_note text, p_photos text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_report(p_request uuid, p_lat double precision, p_lng double precision, p_accuracy_m real, p_crop smallint, p_second_crop smallint, p_note text, p_photos text[]) TO person;

GRANT SELECT ON TABLE public.alerts TO person;

GRANT UPDATE(read_at) ON TABLE public.alerts TO person;

GRANT SELECT,INSERT,DELETE ON TABLE public.assignments TO person;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.crops TO person;

GRANT DELETE ON TABLE public.devices TO person;

GRANT SELECT(id) ON TABLE public.devices TO person;

GRANT SELECT(parcel_id),UPDATE(parcel_id) ON TABLE public.devices TO person;

GRANT SELECT(name),UPDATE(name) ON TABLE public.devices TO person;

GRANT SELECT(location),UPDATE(location) ON TABLE public.devices TO person;

GRANT SELECT(is_active),UPDATE(is_active) ON TABLE public.devices TO person;

GRANT SELECT(last_seen_at) ON TABLE public.devices TO person;

GRANT SELECT(created_at) ON TABLE public.devices TO person;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.farms TO person;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.governorates TO person;

GRANT SELECT ON TABLE public.inspection_photos TO person;

GRANT SELECT,DELETE ON TABLE public.inspections TO person;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.parcels TO person;

GRANT INSERT,DELETE,UPDATE ON TABLE public.profiles TO person;

GRANT SELECT(id) ON TABLE public.profiles TO person;

GRANT SELECT(full_name) ON TABLE public.profiles TO person;

GRANT SELECT(role) ON TABLE public.profiles TO person;

GRANT SELECT(phone) ON TABLE public.profiles TO person;

GRANT SELECT(language) ON TABLE public.profiles TO person;

GRANT SELECT(is_active) ON TABLE public.profiles TO person;

GRANT SELECT(created_at) ON TABLE public.profiles TO person;

GRANT SELECT(username) ON TABLE public.profiles TO person;

GRANT SELECT ON TABLE public.report_requests TO person;

GRANT SELECT ON TABLE public.inspection_list TO person;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.name_fixes TO person;

GRANT SELECT ON TABLE public.parcel_status TO person;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.weekly_runs TO person;

GRANT SELECT ON TABLE public.parcel_latest_status TO person;

GRANT SELECT ON TABLE public.parcel_pixels TO person;

GRANT SELECT ON TABLE public.parcel_shapes TO person;

GRANT SELECT ON TABLE public.pixel_results TO person;

GRANT SELECT,INSERT,DELETE ON TABLE public.push_tokens TO person;

GRANT UPDATE(last_used_at) ON TABLE public.push_tokens TO person;

GRANT SELECT ON TABLE public.report_request_list TO person;

GRANT SELECT ON TABLE public.sat_jobs TO person;

GRANT SELECT ON TABLE public.sensor_readings TO person;
