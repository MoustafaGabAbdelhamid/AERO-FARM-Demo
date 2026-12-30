-- Who sees what, and what a person needs to know about a parcel.
--   Moderators and the admin read the results themselves. A farm owner gets only the current state, in words
--   and one of two levels. An inspector gets nothing of the model.
--   The current state comes from the newest clear picture. Clouds never hide it.

-- 1. Farms that are archived exist only for the admin ------------------------------------------------------
alter table public.farms add column archived_at timestamptz;
alter table public.farms drop constraint farms_governorate_id_name_key;
create unique index farms_name on public.farms (governorate_id, name) where archived_at is null;

create or replace function private.my_parcels() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select pa.id
  from public.parcels pa
  join public.farms f on f.id = pa.farm_id
  where (select private.is_admin())
     or (f.archived_at is null and exists (
          select 1
          from public.assignments a
          join public.profiles p on p.id = a.profile_id and p.is_active
          where a.farm_id = pa.farm_id
            and a.profile_id = (select private.person())
            and (a.parcel_id is null or a.parcel_id = pa.id)));
$$;
create or replace function private.can_see_parcel(p_parcel uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select p_parcel in (select private.my_parcels()) $$;

create function private.my_farms() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select f.id
  from public.farms f
  where (select private.is_admin())
     or (f.archived_at is null and exists (
          select 1 from public.assignments a join public.profiles p on p.id = a.profile_id and p.is_active
          where a.profile_id = (select private.person()) and a.farm_id = f.id));
$$;
create or replace function private.can_see_farm(p_farm uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select p_farm in (select private.my_farms()) $$;
alter policy farms_read on public.farms using (id in (select private.my_farms()));

-- 2. Results: only for moderators and the admin ------------------------------------------------------------
create function private.reads_results() returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select coalesce(private.my_role() in ('moderator', 'admin'), false) $$;

-- The published weeks of the farms a person can see. A week of the final model can belong to no farm: then
-- its parcels decide.
create function private.my_runs() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select r.id from public.weekly_runs r where r.is_published and r.farm_id in (select private.my_farms())
  union
  select s.run_id from public.parcel_status s join public.weekly_runs r on r.id = s.run_id
  where r.is_published and r.farm_id is null and s.parcel_id in (select private.my_parcels());
$$;
alter policy weekly_runs_read on public.weekly_runs using ((select private.reads_results()) and id in (select private.my_runs()));
alter policy parcel_status_read on public.parcel_status
  using ((select private.reads_results()) and parcel_id in (select private.my_parcels()) and run_id in (select private.my_runs()));
alter policy pixel_results_read on public.pixel_results
  using ((select private.reads_results()) and parcel_id in (select private.my_parcels()) and run_id in (select private.my_runs()));

-- 3. The current state: the newest clear picture -----------------------------------------------------------
-- A week in which clouds covered the whole farm has no results, only this line.
create table public.cloudy_weeks (
  farm_id uuid not null references public.farms (id) on delete cascade,
  week_start date not null,
  primary key (farm_id, week_start)
);
alter table public.cloudy_weeks enable row level security;
grant select on public.cloudy_weeks to person;
create policy cloudy_weeks_read on public.cloudy_weeks for select to person
  using ((select private.reads_results()) and farm_id in (select private.my_farms()));

create index parcel_status_clear on public.parcel_status (parcel_id, run_id) where horizon = 'now' and status <> 'no_data';

create view private.current_weeks as
  select c.parcel_id, c.run_id, c.week_start, c.picture_date, c.source,
         exists (select 1 from public.parcel_status n join public.weekly_runs r on r.id = n.run_id
                 where n.parcel_id = c.parcel_id and n.horizon = 'now' and n.status = 'no_data' and r.is_published and r.week_start > c.week_start)
         or exists (select 1 from public.cloudy_weeks w join public.parcels p on p.farm_id = w.farm_id
                    where p.id = c.parcel_id and w.week_start > c.week_start) as clouds
  from (
    select distinct on (s.parcel_id) s.parcel_id, s.run_id, r.week_start, r.picture_date, r.source
    from public.parcel_status s
    join public.weekly_runs r on r.id = s.run_id and r.is_published
    where s.horizon = 'now' and s.status <> 'no_data'
    order by s.parcel_id, r.week_start desc, r.created_at desc
  ) c;

-- The states of today and the forecasts made from the same picture, for moderators and the admin.
drop view public.parcel_latest_status;
create function public.current_states(p_parcel uuid default null)
    returns table (parcel_id uuid, horizon public.horizon, status public.health_state, main_cause text, score real, vegetation real, chlorophyll real, water real,
                   salinity real, week_start date, picture_date date, source public.run_source, clouds boolean)
    language sql stable security definer
    set search_path to ''
    as $$
  select s.parcel_id, s.horizon, s.status, s.main_cause, s.score, s.vegetation, s.chlorophyll, s.water, s.salinity, c.week_start, c.picture_date, c.source, c.clouds
  from private.current_weeks c
  join public.parcel_status s on s.parcel_id = c.parcel_id and s.run_id = c.run_id
  where (select private.reads_results())
    and (p_parcel is null or c.parcel_id = p_parcel)
    and c.parcel_id in (select private.my_parcels());
$$;

-- The two levels of a state. They only choose the colour and the urgency of the advice.
create function private.level_of(p_state public.health_state, p_score real) returns integer
    language sql immutable
    set search_path to ''
    as $$ select case when p_state = 'healthy' and p_score < 60 or p_state = 'not_healthy' and p_score < 30 then 2 else 1 end $$;

-- What a farm owner gets: no score, no forecast, no history.
create function public.owner_states()
    returns table (parcel_id uuid, state public.health_state, level integer, cause text, picture date, clouds boolean, source public.run_source)
    language sql stable security definer
    set search_path to ''
    as $$
  select s.parcel_id, s.status, private.level_of(s.status, s.score), s.main_cause, coalesce(c.picture_date, c.week_start), c.clouds, c.source
  from private.current_weeks c
  join public.parcel_status s on s.parcel_id = c.parcel_id and s.run_id = c.run_id and s.horizon = 'now'
  where (select private.my_role()) = 'farm_owner' and c.parcel_id in (select private.my_parcels());
$$;

-- The squares on the map: the same picture as the state, or an older week for moderators.
create function private.square_shapes(p_parcel uuid, p_run uuid)
    returns table (pixel_x integer, pixel_y integer, centre_lat double precision, centre_lng double precision, square json)
    language sql stable security definer
    set search_path to ''
    as $$
  select x.pixel_x, x.pixel_y, extensions.st_y(c.pt), extensions.st_x(c.pt), extensions.st_asgeojson(extensions.st_transform(c.piece, 4326), 7)::json
  from public.pixel_results x
  cross join (select pa.utm_epsg, extensions.st_transform(pa.boundary, pa.utm_epsg) as geom from public.parcels pa where pa.id = p_parcel) s
  cross join lateral (
    -- The biggest piece, if the parcel's edge cuts the square in two.
    select d.geom as piece, extensions.st_transform(extensions.st_pointonsurface(d.geom), 4326) as pt
    from extensions.st_dump(extensions.st_collectionextract(extensions.st_intersection(
           s.geom, extensions.st_makeenvelope(x.pixel_x - 5, x.pixel_y - 5, x.pixel_x + 5, x.pixel_y + 5, s.utm_epsg)), 3)) d
    order by extensions.st_area(d.geom) desc
    limit 1
  ) c
  where x.parcel_id = p_parcel and x.run_id = p_run;
$$;

drop function public.parcel_pixel_map(uuid, uuid);
create function public.parcel_squares(p_parcel uuid, p_run uuid default null)
    returns table (x integer, y integer, lat double precision, lng double precision, square json, now public.health_state, week_1 public.health_state, week_2 public.health_state,
                   cause text, cause_week_1 text, cause_week_2 text, score real, vegetation real, chlorophyll real, water real, salinity real)
    language sql stable security definer
    set search_path to ''
    as $$
  with chosen as (select coalesce(p_run, (select run_id from private.current_weeks where parcel_id = p_parcel)) as id)
  select r.pixel_x, r.pixel_y, s.centre_lat, s.centre_lng, s.square, r.now, r.week_1, r.week_2, r.cause, r.cause_week_1, r.cause_week_2, r.score, r.vegetation, r.chlorophyll, r.water, r.salinity
  from chosen
  join public.pixel_results r on r.run_id = chosen.id and r.parcel_id = p_parcel
  join private.square_shapes(p_parcel, chosen.id) s on s.pixel_x = r.pixel_x and s.pixel_y = r.pixel_y
  where (select private.reads_results()) and private.can_see_parcel(p_parcel) and (p_run is null or p_run in (select private.my_runs()));
$$;
create function public.owner_squares(p_parcel uuid)
    returns table (x integer, y integer, lat double precision, lng double precision, square json, state public.health_state, level integer, cause text)
    language sql stable security definer
    set search_path to ''
    as $$
  with chosen as (select run_id as id from private.current_weeks where parcel_id = p_parcel)
  select r.pixel_x, r.pixel_y, s.centre_lat, s.centre_lng, s.square, r.now, private.level_of(r.now, r.score), r.cause
  from chosen
  join public.pixel_results r on r.run_id = chosen.id and r.parcel_id = p_parcel
  join private.square_shapes(p_parcel, chosen.id) s on s.pixel_x = r.pixel_x and s.pixel_y = r.pixel_y
  where (select private.my_role()) = 'farm_owner' and private.can_see_parcel(p_parcel);
$$;

-- 4. People ------------------------------------------------------------------------------------------------
-- Everybody reads their own profile, the admin all. A moderator gets names where the work needs them, never a
-- phone number or a username.
alter policy profiles_read on public.profiles using (id = (select private.person()) or (select private.is_admin()));
drop policy profiles_admin_insert on public.profiles;
drop policy profiles_admin_delete on public.profiles;
alter policy profiles_admin_update on public.profiles using ((select private.is_admin())) with check ((select private.is_admin()) and (id <> (select private.person()) or is_active));
drop function private.can_see_profile(uuid);

create function private.name_of(p_profile uuid) returns text
    language sql stable security definer
    set search_path to ''
    as $$ select full_name from public.profiles where id = p_profile and ((select private.reads_results()) or id = (select private.person())) $$;

-- Only the admin gives and takes away access.
alter policy assignments_insert on public.assignments
  with check ((select private.is_admin()) and assigned_by = (select private.person()) and (private.role_of(profile_id) <> 'farm_owner' or parcel_id is not null));
alter policy assignments_delete on public.assignments using ((select private.is_admin()));
alter policy assignments_read on public.assignments using ((select private.is_admin()) or (profile_id = (select private.person()) and (select private.my_role()) is not null));
drop function private.moderates_parcel(uuid, uuid);

-- The lists belong to the program: no person changes them. Only active people read them.
drop policy crops_admin_insert on public.crops;
drop policy crops_admin_update on public.crops;
drop policy crops_admin_delete on public.crops;
drop policy governorates_admin_insert on public.governorates;
drop policy governorates_admin_update on public.governorates;
drop policy governorates_admin_delete on public.governorates;
alter policy crops_read on public.crops using ((select private.my_role()) is not null);
alter policy governorates_read on public.governorates using ((select private.my_role()) is not null);

-- A push address is saved only through its function.
drop policy push_tokens_insert on public.push_tokens;
drop policy push_tokens_update on public.push_tokens;

-- Moderators read approved reports, not the ones that wait or were rejected.
alter policy inspections_read on public.inspections
  using ((select private.is_admin())
      or (inspector_id = (select private.person()) and (select private.my_role()) is not null)
      or (review = 'approved' and (select private.my_role()) = 'moderator' and parcel_id in (select private.my_parcels())));
alter policy report_requests_read on public.report_requests
  using ((select private.is_admin()) or (inspector_id = (select private.person()) and (select private.my_role()) = 'inspector'));

-- 5. English names stay with their thing -------------------------------------------------------------------
-- Empty: the app writes the English itself from the Arabic.
alter table public.farms add column name_en text;
alter table public.parcels add column name_en text;
alter table public.profiles add column name_en text;
alter table public.devices add column name_en text;
create function private.plain_name(p text) returns text
    language sql immutable
    set search_path to ''
    as $$ select btrim(regexp_replace(replace(translate(p, '٠١٢٣٤٥٦٧٨٩', '0123456789'), 'ـ', ''), '\s+', ' ', 'g')) $$;
update public.farms t set name_en = f.en from public.name_fixes f where f.ar = private.plain_name(t.name);
update public.parcels t set name_en = f.en from public.name_fixes f where f.ar = private.plain_name(t.name);
update public.profiles t set name_en = f.en from public.name_fixes f where f.ar = private.plain_name(t.full_name);
update public.devices t set name_en = f.en from public.name_fixes f where f.ar = private.plain_name(t.name);
drop table public.name_fixes;
drop function private.plain_name(text);
grant select (name_en), update (name_en) on public.farms, public.parcels, public.profiles, public.devices to person;
grant select (archived_at) on public.farms to person;

create function private.name_en_of(p_profile uuid) returns text
    language sql stable security definer
    set search_path to ''
    as $$ select name_en from public.profiles where id = p_profile and ((select private.reads_results()) or id = (select private.person())) $$;

-- 6. One alert for each parcel -------------------------------------------------------------------------------
-- An owner has at most one open alert for a parcel. It follows the newest clear picture.
alter table public.alerts add column better_at timestamptz; -- the parcel was healthy again
alter table public.alerts add column picture date;
alter table public.alerts drop constraint alerts_run_id_parcel_id_owner_id_kind_key;
update public.alerts a set picture = coalesce(r.picture_date, r.week_start) from public.weekly_runs r where r.id = a.run_id;
-- Owners get no forecasts any more, and the piles become one.
delete from public.alerts where kind = 'forecast_not_healthy';
update public.alerts a set better_at = now()
where read_at is null
  and exists (select 1 from public.alerts n where n.owner_id = a.owner_id and n.parcel_id = a.parcel_id and (n.picture, n.created_at, n.id) > (a.picture, a.created_at, a.id));
alter table public.alerts alter column picture set not null;
create unique index alerts_one_open on public.alerts (owner_id, parcel_id) where read_at is null and better_at is null;
alter policy alerts_read on public.alerts
  using ((owner_id = (select private.person()) and (select private.my_role()) = 'farm_owner' and parcel_id in (select private.my_parcels())) or (select private.is_admin()));
alter policy alerts_mark_read on public.alerts
  using (owner_id = (select private.person()) and (select private.my_role()) = 'farm_owner' and parcel_id in (select private.my_parcels()))
  with check (owner_id = (select private.person()));

create function private.follow_alerts(p_parcels uuid[]) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  create temp table if not exists follow_now (owner_id uuid, parcel_id uuid, run_id uuid, picture date, state public.health_state, cause text) on commit drop;
  truncate follow_now;
  insert into follow_now
  select distinct a.profile_id, pa.id, c.run_id, coalesce(c.picture_date, c.week_start), s.status, s.main_cause
  from public.parcels pa
  join public.farms f on f.id = pa.farm_id and f.archived_at is null
  join private.current_weeks c on c.parcel_id = pa.id
  join public.parcel_status s on s.parcel_id = pa.id and s.run_id = c.run_id and s.horizon = 'now'
  join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  where pa.id = any (p_parcels);

  -- Still not healthy: the open alert gets the newest picture. No second alert, no second push.
  update public.alerts a set run_id = n.run_id, picture = n.picture, main_cause = n.cause, status = n.state
  from follow_now n
  where a.owner_id = n.owner_id and a.parcel_id = n.parcel_id and a.read_at is null and a.better_at is null and n.state = 'not_healthy' and a.picture <= n.picture;
  -- Healthy again.
  update public.alerts a set better_at = now()
  from follow_now n
  where a.owner_id = n.owner_id and a.parcel_id = n.parcel_id and a.read_at is null and a.better_at is null and n.state <> 'not_healthy' and a.picture <= n.picture;
  -- New trouble. After "I did it" a new alert comes only for a picture taken 14 days later or more.
  insert into public.alerts (run_id, parcel_id, owner_id, kind, status, main_cause, picture)
  select n.run_id, n.parcel_id, n.owner_id, 'now_not_healthy', n.state, n.cause, n.picture
  from follow_now n
  where n.state = 'not_healthy'
    and not exists (select 1 from public.alerts o where o.owner_id = n.owner_id and o.parcel_id = n.parcel_id
                    and ((o.read_at is null and o.better_at is null) or (o.read_at is not null and n.picture < (o.read_at at time zone 'Africa/Cairo')::date + 14)
                         or (o.better_at is not null and n.picture <= o.picture)));
end;
$$;
create or replace function private.make_parcel_alerts(p_run uuid, p_parcels uuid[]) returns void
    language sql security definer
    set search_path to ''
    as $$ select private.follow_alerts(p_parcels) $$;
create or replace function private.assignments_make_alerts() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if new.parcel_id is not null and private.role_of(new.profile_id) = 'farm_owner' then perform private.follow_alerts(array[new.parcel_id]); end if;
  return null;
end;
$$;

-- 7. The lists for inspectors and the admin ------------------------------------------------------------------
drop view public.inspection_list;
create view public.inspection_list with (security_invoker = 'true') as
  select i.id, i.request_id, i.parcel_id, pa.name as parcel_name, pa.name_en as parcel_name_en, pa.farm_id, f.name as farm_name, f.name_en as farm_name_en,
         i.inspector_id, private.name_of(i.inspector_id) as inspector_name, private.name_en_of(i.inspector_id) as inspector_name_en,
         i.photo_date, i.gps_accuracy_m, i.distance_to_parcel_m, extensions.st_y(i.location) as lat, extensions.st_x(i.location) as lng,
         i.crop_id, i.second_crop_id, i.is_mixed_parcel, i.note, i.review, i.review_note, i.reviewed_by, i.reviewed_at, i.created_at,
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
         r.photos_needed, r.status, r.requested_at, last.id as last_report_id, last.review_note as last_review_note, last.created_at as last_sent_at,
         case when r.pixel_x is not null then extensions.st_asgeojson(extensions.st_transform(extensions.st_intersection(
           extensions.st_transform(pa.boundary, pa.utm_epsg), extensions.st_makeenvelope(r.pixel_x - 5, r.pixel_y - 5, r.pixel_x + 5, r.pixel_y + 5, pa.utm_epsg)), 4326), 7)::json end as square,
         r.pixel_x, r.pixel_y
  from public.report_requests r
  join public.parcels pa on pa.id = r.parcel_id
  join public.farms f on f.id = pa.farm_id
  left join lateral (select i.id, i.review_note, i.created_at from public.inspections i where i.request_id = r.id order by i.created_at desc limit 1) last on true;
grant select on public.report_request_list to person;

drop function public.parcel_owners(uuid);
create function public.parcel_owners(p_farm uuid) returns table (parcel_id uuid, owner_id uuid, name text, name_en text)
    language sql stable security definer
    set search_path to ''
    as $$
  select pa.id, pr.id, pr.full_name, pr.name_en
  from public.parcels pa
  join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  where pa.farm_id = p_farm and (select private.reads_results()) and pa.id in (select private.my_parcels())
  order by pa.id, pr.full_name;
$$;

-- 8. Rights of the new functions ------------------------------------------------------------------------------
grant execute on function private.my_farms(), private.my_runs(), private.reads_results(), private.name_of(uuid), private.name_en_of(uuid),
  public.current_states(uuid), public.owner_states(), public.parcel_squares(uuid, uuid), public.owner_squares(uuid), public.parcel_owners(uuid) to person;
revoke all on function private.follow_alerts(uuid[]), private.square_shapes(uuid, uuid), private.level_of(public.health_state, real) from public;
