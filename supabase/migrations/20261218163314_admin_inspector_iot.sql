-- AERO-FARM database: admin tools, inspector check, sensors and push alerts (7)
--  1. New-farm alerts use the newest week THAT HAS RESULTS for the parcel
--     (each farm can have its own weekly runs).
--  2. admin_import_farm: the admin adds a farm and its parcels from a KML file.
--  3. admin_create_device / admin_new_device_key: a sensor box and its secret key.
--  4. check_inspection_spot: tells the inspector, before uploading, if he is close enough.
--  5. inspection_list: inspections with their position as numbers, parcel and inspector names.
--  6. register_push_token / push sending: new alerts are pushed to the farmer's phone.

-- 1. Alerts for a newly assigned farmer: the newest week with results for that parcel ----

create or replace function private.assignments_make_alerts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
begin
  if new.parcel_id is null or private.role_of(new.profile_id) <> 'farmer' then
    return null;
  end if;

  select r.id into v_run
  from public.weekly_runs r
  where r.is_published
    and exists (select 1 from public.pixel_results x where x.run_id = r.id and x.parcel_id = new.parcel_id)
  order by r.week_start desc, r.created_at desc
  limit 1;

  if v_run is not null then
    perform private.refresh_parcel_status(v_run, array[new.parcel_id]);
  end if;
  return null;
end;
$$;

-- refresh_parcel_status makes alerts only for the newest week. With one run per farm,
-- "newest" must be compared by week, not by run: a run is current if no published run
-- has a LATER week. (Unchanged rule; written out again here only as a reminder.)

-- 2. Import a farm from KML ---------------------------------------------------
-- p_parcels: [{ "name": "Lawn A", "crop_id": 9 or null, "geometry": <GeoJSON Polygon/MultiPolygon> }]
-- The app reads the KML file and sends the shapes; the original file is kept in Storage
-- (bucket farm-kml, path p_kml_path). Pixels are built straight away. With p_make_demo,
-- 13 weeks of made-up results are added so the farm can be shown before real data exists.

create or replace function public.admin_import_farm(
  p_governorate smallint,
  p_farm_name text,
  p_kml_path text,
  p_parcels jsonb,
  p_make_demo boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_farm uuid;
  v_ids uuid[];
  v_count integer;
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
  select array_agg(id), count(*) into v_ids, v_count from ins;

  -- Sanity: no empty shape, and nothing huge (a wrong file in degrees/metres mix-up).
  select p.name into v_bad
  from public.parcels p
  where p.farm_id = v_farm and (p.area_feddan is null or p.area_feddan <= 0 or p.area_feddan > 5000)
  limit 1;
  if v_bad is not null then
    raise exception 'Parcel "%" has no usable shape or is too big', v_bad using errcode = 'check_violation';
  end if;

  perform private.build_parcel_pixels(v_ids);

  if p_make_demo then
    perform private.make_mock_history(v_farm, 13);
  end if;
  return v_farm;
end;
$$;

revoke all on function public.admin_import_farm(smallint, text, text, jsonb, boolean) from public, anon;
grant execute on function public.admin_import_farm(smallint, text, text, jsonb, boolean) to authenticated;

-- 3. Sensor boxes and their keys ---------------------------------------------
-- The key is shown once to the admin and then only its hash is kept.
-- The box sends it with every reading (server function iot-ingest).

create or replace function private.new_device_key()
returns text
language sql volatile set search_path = ''
as $$
  select 'dev_' || encode(extensions.gen_random_bytes(20), 'hex');
$$;

create or replace function private.device_key_hash(p_key text)
returns text
language sql immutable set search_path = ''
as $$
  select encode(extensions.digest(p_key, 'sha256'), 'hex');
$$;

create or replace function public.admin_create_device(p_parcel uuid, p_name text)
returns table (device_id uuid, device_key text)
language plpgsql
security definer
set search_path = ''
as $$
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

-- A lost key: make a new one (the old one stops working at once).
create or replace function public.admin_new_device_key(p_device uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function private.new_device_key() from public, anon, authenticated;
revoke all on function private.device_key_hash(text) from public, anon, authenticated;
revoke all on function public.admin_create_device(uuid, text) from public, anon;
revoke all on function public.admin_new_device_key(uuid) from public, anon;
grant execute on function public.admin_create_device(uuid, text) to authenticated;
grant execute on function public.admin_new_device_key(uuid) to authenticated;

-- The server function looks devices up by key hash.
create index if not exists devices_key_hash_idx on public.devices (key_hash);

-- 4. Inspector: am I close enough? ----------------------------------------------
-- Same rule as the check on save (inside, or within min(GPS accuracy, 15 m) of the edge),
-- asked BEFORE the photo is uploaded. Runs with the caller's rights: an inspector only
-- gets an answer for parcels assigned to him.

create or replace function public.check_inspection_spot(
  p_parcel uuid, p_lat double precision, p_lng double precision, p_accuracy_m real
)
returns table (distance_m real, allowed_m real, ok boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.dist::real,
         least(greatest(p_accuracy_m, 0), 15)::real,
         d.dist <= least(greatest(p_accuracy_m, 0), 15)
  from (
    select extensions.st_distance(
             extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
             p.boundary::extensions.geography) as dist
    from public.parcels p
    where p.id = p_parcel
  ) d;
$$;

revoke all on function public.check_inspection_spot(uuid, double precision, double precision, real) from public, anon;
grant execute on function public.check_inspection_spot(uuid, double precision, double precision, real) to authenticated;

-- 5. Inspections as the app shows them -----------------------------------------------

create view public.inspection_list
with (security_invoker = true)
as
select i.id, i.parcel_id, pa.name as parcel_name, pa.farm_id, f.name as farm_name,
       i.inspector_id, pr.full_name as inspector_name,
       i.photo_path, i.photo_date, i.gps_accuracy_m, i.distance_to_parcel_m,
       extensions.st_y(i.location) as lat, extensions.st_x(i.location) as lng,
       i.crop_label_raw, i.condition, i.stress_report, i.note, i.is_mixed_parcel,
       i.verified_by, i.verified_at, i.created_at
from public.inspections i
join public.parcels pa on pa.id = i.parcel_id
join public.farms f on f.id = pa.farm_id
left join public.profiles pr on pr.id = i.inspector_id;

revoke all on public.inspection_list from public, anon;
grant select on public.inspection_list to authenticated;

-- 6. Push alerts -------------------------------------------------------------------
-- The app registers the phone's Expo push token. A token moves with the phone:
-- when someone else logs in on that phone, the token is moved to him.

create or replace function public.register_push_token(p_token text, p_platform public.device_platform)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select private.my_role()) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$' then
    raise exception 'Not an Expo push token' using errcode = 'check_violation';
  end if;
  insert into public.push_tokens (profile_id, token, platform, last_used_at)
  values ((select auth.uid()), p_token, p_platform, now())
  on conflict (token) do update
    set profile_id = excluded.profile_id, platform = excluded.platform, last_used_at = now();
end;
$$;

revoke all on function public.register_push_token(text, public.device_platform) from public, anon;
grant execute on function public.register_push_token(text, public.device_platform) to authenticated;

-- Sending: new alert rows -> one message per phone, through Expo's push service
-- (https://exp.host). Uses pg_net, so the request is sent after the transaction and
-- never slows down or breaks saving the alerts.
create extension if not exists pg_net with schema extensions;

create or replace function private.alerts_push()
returns trigger
language plpgsql
security definer
set search_path = ''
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
               when 'now_critical' then 'اعمل اليوم'
               when 'now_stressed' then 'اعمل هذا الأسبوع'
               else 'قد يحتاج عملاً الأسبوع القادم' end
             else case n.kind
               when 'now_critical' then 'act today'
               when 'now_stressed' then 'act this week'
               else 'may need action next week' end
             end,
           'data', jsonb_build_object('screen', 'alerts', 'alertId', n.id)
         ))
    into v_messages
  from new_rows n
  join public.parcels pa on pa.id = n.parcel_id
  join public.profiles pr on pr.id = n.farmer_id and pr.is_active
  join public.push_tokens t on t.profile_id = n.farmer_id;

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

create trigger alerts_push
after insert on public.alerts
referencing new table as new_rows
for each statement execute function private.alerts_push();

revoke all on function private.alerts_push() from public, anon, authenticated;
