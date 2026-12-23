-- AERO-FARM database: tables (1 of 4)
-- Hierarchy: governorate -> farm -> parcels -> pixels.
-- Coordinates: shapes are stored in WGS84 longitude/latitude (EPSG:4326), as KML gives them.
-- Pixels are Sentinel-2 pixel centres in UTM metres (pixel_x, pixel_y); the UTM zone is
-- stored once per parcel (parcels.utm_epsg). Normal form: 3NF, except the derived /
-- snapshot columns listed in the docs (parcel_status, area_feddan, centroid, utm_epsg,
-- alerts.status/main_cause, inspections.collector_role).

create extension if not exists postgis with schema extensions;

-- Fixed value lists --------------------------------------------------------

create type public.app_role as enum ('admin', 'moderator', 'farmer', 'inspector');

-- Labels for every pixel. not_planted and no_data are the two "grey" labels.
create type public.health_label as enum (
  'healthy', 'watch', 'stressed', 'critical', 'not_planted', 'no_data'
);

create type public.horizon as enum ('now', 'week_1', 'week_2');

-- Where a weekly run's labels came from. 'mock' = made-up demo labels.
create type public.run_source as enum ('mock', 'ndvi_rule', 'model');

create type public.alert_kind as enum ('now_stressed', 'now_critical', 'forecast_critical');

create type public.device_platform as enum ('ios', 'android', 'web');

-- Lookup lists ---------------------------------------------------------------

create table public.governorates (
  id smallint generated always as identity primary key,
  name_en text not null unique,
  name_ar text not null
);

create table public.crops (
  id smallint generated always as identity primary key,
  name_en text not null unique,
  name_ar text not null
);

-- People ---------------------------------------------------------------------

-- One row per person. id is the same as the login user (auth.users).
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  role public.app_role not null,
  phone text,
  language text not null default 'en' check (language in ('en', 'ar')),
  is_active boolean not null default true,
  -- The phone this account is locked to after the one-time code is used.
  device_id text,
  device_bound_at timestamptz,
  created_at timestamptz not null default now()
);

-- Places -------------------------------------------------------------------

create table public.farms (
  id uuid primary key default gen_random_uuid(),
  governorate_id smallint not null references public.governorates (id),
  name text not null,
  kml_path text,                       -- original KML file in Storage (bucket farm-kml)
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (governorate_id, name)
);

create table public.parcels (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  name text not null,
  crop_id smallint references public.crops (id),   -- empty = not planted (fallow)
  boundary extensions.geometry(MultiPolygon, 4326) not null,
  -- Filled in automatically from the boundary (see logic file).
  area_feddan numeric(10, 2),
  centroid extensions.geometry(Point, 4326),
  utm_epsg integer,                    -- UTM zone of the parcel, e.g. 32636 = zone 36N
  created_at timestamptz not null default now(),
  unique (farm_id, name),
  -- Lets assignments check that a parcel belongs to the farm it names.
  unique (id, farm_id)
);

create index parcels_farm_idx on public.parcels (farm_id);
create index parcels_crop_idx on public.parcels (crop_id);
create index parcels_boundary_idx on public.parcels using gist (boundary);

-- The parcel's 10 m Sentinel-2 pixels (stored once, reused every week).
-- A pixel belongs to the parcel if more than 50% of its square is inside.
create table public.parcel_pixels (
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  pixel_x integer not null,            -- pixel centre, UTM easting in metres
  pixel_y integer not null,            -- pixel centre, UTM northing in metres
  inside_share real not null check (inside_share > 0.5 and inside_share <= 1),
  primary key (parcel_id, pixel_x, pixel_y)
);

-- People <-> places ----------------------------------------------------------

-- Who may see what. parcel_id empty = the whole farm (also parcels added later).
-- Used for moderators, farmers (always single parcels) and inspectors.
create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  farm_id uuid not null references public.farms (id) on delete cascade,
  parcel_id uuid,
  assigned_by uuid default auth.uid() references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  foreign key (parcel_id, farm_id) references public.parcels (id, farm_id) on delete cascade,
  unique nulls not distinct (profile_id, farm_id, parcel_id)
);

create index assignments_profile_idx on public.assignments (profile_id);
create index assignments_farm_idx on public.assignments (farm_id);
create index assignments_parcel_idx on public.assignments (parcel_id);

-- Login -----------------------------------------------------------------------

-- One-time login codes. Only a hash is stored; the app can never read this table.
create table public.login_codes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  code_hash text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_device_id text
);

create index login_codes_profile_idx on public.login_codes (profile_id);

-- Every code try, right or wrong, so a phone can be blocked after too many
-- wrong tries. Written and read only by the login server function.
create table public.login_attempts (
  id bigint generated always as identity primary key,
  device_id text not null,
  code_id uuid references public.login_codes (id) on delete set null,  -- set when the code matched
  success boolean not null,
  attempted_at timestamptz not null default now()
);

create index login_attempts_device_time_idx on public.login_attempts (device_id, attempted_at desc);

-- Phones that receive push alerts (Expo push tokens).
create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  token text not null unique,
  platform public.device_platform not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index push_tokens_profile_idx on public.push_tokens (profile_id);

-- Satellite and model --------------------------------------------------------

create table public.weekly_runs (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,            -- Monday of the week
  picture_date date,                   -- day the satellite took the picture
  source public.run_source not null,
  model_version text,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create index weekly_runs_week_idx on public.weekly_runs (week_start desc);

-- One row per parcel pixel per run (the model's agreed format, minus the parts that
-- never change week to week: the UTM zone lives on parcels, inside_share on parcel_pixels).
create table public.pixel_results (
  run_id uuid not null references public.weekly_runs (id) on delete cascade,
  parcel_id uuid not null,
  pixel_x integer not null,
  pixel_y integer not null,
  now public.health_label not null,
  week_1 public.health_label,
  week_2 public.health_label,
  conf_now real check (conf_now between 0 and 1),
  conf_week_1 real check (conf_week_1 between 0 and 1),
  conf_week_2 real check (conf_week_2 between 0 and 1),
  -- Optional cause scores, 0..1
  vigor real check (vigor between 0 and 1),
  water real check (water between 0 and 1),
  nutrition real check (nutrition between 0 and 1),
  disease real check (disease between 0 and 1),
  salinity real check (salinity between 0 and 1),
  bare real check (bare between 0 and 1),
  primary key (run_id, parcel_id, pixel_x, pixel_y),
  foreign key (parcel_id, pixel_x, pixel_y)
    references public.parcel_pixels (parcel_id, pixel_x, pixel_y) on delete cascade
);

create index pixel_results_parcel_idx on public.pixel_results (parcel_id, run_id);

-- Each parcel's status per run and period (filled automatically, 10% rule).
create table public.parcel_status (
  run_id uuid not null references public.weekly_runs (id) on delete cascade,
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  horizon public.horizon not null,
  status public.health_label not null,
  worst_share real,                    -- share of counted pixels with that status
  no_data_share real,
  main_cause text,
  pixel_count integer not null,
  primary key (run_id, parcel_id, horizon)
);

create index parcel_status_parcel_idx on public.parcel_status (parcel_id);

-- Warnings ---------------------------------------------------------------

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.weekly_runs (id) on delete cascade,
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  farmer_id uuid not null references public.profiles (id) on delete cascade,
  kind public.alert_kind not null,
  status public.health_label not null,   -- snapshot at alert time
  main_cause text,                       -- snapshot at alert time
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (run_id, parcel_id, farmer_id, kind)
);

create index alerts_farmer_idx on public.alerts (farmer_id, created_at desc);
create index alerts_parcel_idx on public.alerts (parcel_id);

-- IoT ----------------------------------------------------------------------

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  name text not null,
  -- Hash of the device's own key. The app can never read this column.
  key_hash text not null,
  location extensions.geometry(Point, 4326),
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create index devices_parcel_idx on public.devices (parcel_id);

create table public.sensor_readings (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices (id) on delete cascade,
  measured_at timestamptz not null default now(),
  soil_moisture_pct real check (soil_moisture_pct between 0 and 100),
  air_temp_c real check (air_temp_c between -40 and 80),
  air_humidity_pct real check (air_humidity_pct between 0 and 100),
  battery_v real check (battery_v between 0 and 10)
);

create index sensor_readings_device_time_idx on public.sensor_readings (device_id, measured_at desc);

-- Inspector ground truth (fields match the model's ground truth list) ---

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcels (id) on delete cascade,
  inspector_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  collector_role public.app_role,                 -- snapshot, filled automatically
  photo_path text not null unique,                -- path in the inspection-photos bucket
  location extensions.geometry(Point, 4326) not null,
  gps_accuracy_m real not null check (gps_accuracy_m >= 0),
  photo_date timestamptz not null,
  crop_label_raw text,                            -- what the inspector saw, as typed
  condition public.health_label,
  stress_report text,
  note text,
  is_mixed_parcel boolean not null default false,
  kml_block text,
  distance_to_parcel_m real,                      -- filled automatically, 0 = inside
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index inspections_parcel_idx on public.inspections (parcel_id, photo_date desc);
create index inspections_inspector_idx on public.inspections (inspector_id);
