-- AERO-FARM database: security (2 of 4)
-- Rule of thumb: every table has row-level security (RLS) on.
--   admin      -> sees and edits everything
--   moderator  -> only the farms / parcels the admin assigned to him
--   farmer     -> only his assigned parcels, their sensors and his own alerts
--   inspector  -> only his assigned parcels; adds inspections there
-- Nobody using the app can read login codes or device keys.
-- Since Oct 2026 Supabase no longer exposes new tables to the API by itself,
-- so every grant below is explicit. The anon role (not logged in) gets nothing.

-- Helper functions live in a private schema the API does not expose. -------

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Start from zero: remove any default access, then grant only what is listed below.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

-- The caller's role, or null if not logged in / not active.
create or replace function private.my_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = (select auth.uid()) and p.is_active;
$$;

create or replace function private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select private.my_role()) = 'admin', false);
$$;

-- Can the caller see this farm? (admin, or any assignment on the farm)
create or replace function private.can_see_farm(p_farm uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select private.is_admin())
      or exists (
        select 1 from public.assignments a
        join public.profiles p on p.id = a.profile_id and p.is_active
        where a.profile_id = (select auth.uid()) and a.farm_id = p_farm
      );
$$;

-- Can the caller see this parcel? (admin, a parcel assignment, or a whole-farm assignment)
create or replace function private.can_see_parcel(p_parcel uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select private.is_admin())
      or exists (
        select 1
        from public.parcels pa
        join public.assignments a on a.farm_id = pa.farm_id
        join public.profiles p on p.id = a.profile_id and p.is_active
        where pa.id = p_parcel
          and a.profile_id = (select auth.uid())
          and (a.parcel_id is null or a.parcel_id = pa.id)
      );
$$;

-- Is the caller a moderator who covers this spot?
--   p_parcel = null  -> he must have the WHOLE farm
--   p_parcel given   -> the whole farm, or that parcel
create or replace function private.moderates_parcel(p_farm uuid, p_parcel uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select private.my_role()) = 'moderator', false)
     and exists (
       select 1 from public.assignments a
       where a.profile_id = (select auth.uid())
         and a.farm_id = p_farm
         and (a.parcel_id is null or (p_parcel is not null and a.parcel_id = p_parcel))
     );
$$;

-- Another person's role (used inside policies only).
create or replace function private.role_of(p_profile uuid)
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = p_profile;
$$;

-- Can the caller see this person? (self, admin, or a moderator covering
-- a farm/parcel that person is assigned to)
create or replace function private.can_see_profile(p_profile uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_profile = (select auth.uid())
      or (select private.is_admin())
      or exists (
        select 1 from public.assignments theirs
        where theirs.profile_id = p_profile
          and private.moderates_parcel(theirs.farm_id, theirs.parcel_id)
      );
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- Grants: which roles may touch which table at all ---------------------------

grant select on public.governorates to authenticated;
grant select on public.crops to authenticated;
grant select on public.parcel_pixels to authenticated;
-- push_tokens: each person manages only his own phones.
grant select, insert, delete on public.push_tokens to authenticated;
grant update (last_used_at) on public.push_tokens to authenticated;
-- profiles: every column except the phone lock (device_id, device_bound_at).
grant select (id, full_name, role, phone, language, is_active, created_at)
  on public.profiles to authenticated;
grant select on public.farms to authenticated;
grant select on public.parcels to authenticated;
grant select on public.assignments to authenticated;
grant select on public.weekly_runs to authenticated;
grant select on public.pixel_results to authenticated;
grant select on public.parcel_status to authenticated;
grant select on public.alerts to authenticated;
grant select on public.sensor_readings to authenticated;
grant select on public.inspections to authenticated;

-- Admin writes (rows are limited by the policies below).
grant insert, update, delete on public.governorates to authenticated;
grant insert, update, delete on public.crops to authenticated;
grant insert, update, delete on public.profiles to authenticated;
grant insert, update, delete on public.farms to authenticated;
grant insert, update, delete on public.parcels to authenticated;
grant insert, delete on public.assignments to authenticated;
grant insert, update, delete on public.weekly_runs to authenticated;
grant insert, update, delete on public.inspections to authenticated;
grant delete on public.devices to authenticated;

-- Farmers may only mark their alerts as read.
grant update (read_at) on public.alerts to authenticated;

-- devices: every column except the key hash.
grant select (id, parcel_id, name, location, is_active, last_seen_at, created_at)
  on public.devices to authenticated;
grant update (parcel_id, name, location, is_active) on public.devices to authenticated;

-- login_codes, login_attempts: no grant at all. Only server functions (service role) use them.

-- The server side (Edge Functions, import scripts) uses service_role.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Turn on RLS everywhere -----------------------------------------------------

alter table public.governorates enable row level security;
alter table public.crops enable row level security;
alter table public.parcel_pixels enable row level security;
alter table public.login_attempts enable row level security;
alter table public.push_tokens enable row level security;
alter table public.profiles enable row level security;
alter table public.farms enable row level security;
alter table public.parcels enable row level security;
alter table public.assignments enable row level security;
alter table public.login_codes enable row level security;
alter table public.weekly_runs enable row level security;
alter table public.pixel_results enable row level security;
alter table public.parcel_status enable row level security;
alter table public.alerts enable row level security;
alter table public.devices enable row level security;
alter table public.sensor_readings enable row level security;
alter table public.inspections enable row level security;

-- Policies ---------------------------------------------------------------

-- governorates: everyone logged in reads; admin edits.
create policy governorates_read on public.governorates for select to authenticated
  using (true);
create policy governorates_admin_insert on public.governorates for insert to authenticated
  with check ((select private.is_admin()));
create policy governorates_admin_update on public.governorates for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy governorates_admin_delete on public.governorates for delete to authenticated
  using ((select private.is_admin()));

-- crops: everyone logged in reads; admin edits.
create policy crops_read on public.crops for select to authenticated
  using (true);
create policy crops_admin_insert on public.crops for insert to authenticated
  with check ((select private.is_admin()));
create policy crops_admin_update on public.crops for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy crops_admin_delete on public.crops for delete to authenticated
  using ((select private.is_admin()));

-- parcel_pixels: read if you can see the parcel. Written only by the server.
create policy parcel_pixels_read on public.parcel_pixels for select to authenticated
  using (private.can_see_parcel(parcel_id));

-- login_attempts: RLS on and no policies = nobody through the API.

-- push_tokens: an active person sees, adds and removes only his own.
create policy push_tokens_read on public.push_tokens for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.my_role()) is not null);
create policy push_tokens_insert on public.push_tokens for insert to authenticated
  with check (profile_id = (select auth.uid()) and (select private.my_role()) is not null);
create policy push_tokens_update on public.push_tokens for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));
create policy push_tokens_delete on public.push_tokens for delete to authenticated
  using (profile_id = (select auth.uid()));

-- profiles
create policy profiles_read on public.profiles for select to authenticated
  using (private.can_see_profile(id));
create policy profiles_admin_insert on public.profiles for insert to authenticated
  with check ((select private.is_admin()));
create policy profiles_admin_update on public.profiles for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy profiles_admin_delete on public.profiles for delete to authenticated
  using ((select private.is_admin()));

-- farms
create policy farms_read on public.farms for select to authenticated
  using (private.can_see_farm(id));
create policy farms_admin_insert on public.farms for insert to authenticated
  with check ((select private.is_admin()));
create policy farms_admin_update on public.farms for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy farms_admin_delete on public.farms for delete to authenticated
  using ((select private.is_admin()));

-- parcels
create policy parcels_read on public.parcels for select to authenticated
  using (private.can_see_parcel(id));
create policy parcels_admin_insert on public.parcels for insert to authenticated
  with check ((select private.is_admin()));
create policy parcels_admin_update on public.parcels for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy parcels_admin_delete on public.parcels for delete to authenticated
  using ((select private.is_admin()));

-- assignments: you see your own; a moderator sees those on the parcels he covers; admin all.
create policy assignments_read on public.assignments for select to authenticated
  using (
    (profile_id = (select auth.uid()) and (select private.my_role()) is not null)
    or (select private.is_admin())
    or private.moderates_parcel(farm_id, parcel_id)
  );
-- Admin assigns anyone (farmers always to single parcels).
-- A moderator may link farmers to parcels he covers, and inspectors to parcels
-- he covers or to a whole farm he covers. The row must record who assigned it.
create policy assignments_insert on public.assignments for insert to authenticated
  with check (
    assigned_by = (select auth.uid())
    and (private.role_of(profile_id) <> 'farmer' or parcel_id is not null)
    and (
      (select private.is_admin())
      or (
        private.moderates_parcel(farm_id, parcel_id)
        and private.role_of(profile_id) in ('farmer', 'inspector')
      )
    )
  );
create policy assignments_delete on public.assignments for delete to authenticated
  using (
    (select private.is_admin())
    or (
      private.moderates_parcel(farm_id, parcel_id)
      and private.role_of(profile_id) in ('farmer', 'inspector')
    )
  );

-- login_codes: RLS on and no policies = nobody through the API.

-- weekly_runs: everyone logged in reads published runs; admin reads/edits all.
create policy weekly_runs_read on public.weekly_runs for select to authenticated
  using (is_published or (select private.is_admin()));
create policy weekly_runs_admin_insert on public.weekly_runs for insert to authenticated
  with check ((select private.is_admin()));
create policy weekly_runs_admin_update on public.weekly_runs for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy weekly_runs_admin_delete on public.weekly_runs for delete to authenticated
  using ((select private.is_admin()));

-- pixel_results / parcel_status: read if you can see the parcel AND the run
-- (non-admins only see published runs). Written only by the server.
create policy pixel_results_read on public.pixel_results for select to authenticated
  using (
    private.can_see_parcel(parcel_id)
    and exists (select 1 from public.weekly_runs r where r.id = run_id)
  );
create policy parcel_status_read on public.parcel_status for select to authenticated
  using (
    private.can_see_parcel(parcel_id)
    and exists (select 1 from public.weekly_runs r where r.id = run_id)
  );

-- alerts: an active farmer reads and marks his own; admin reads all.
create policy alerts_read on public.alerts for select to authenticated
  using (
    (farmer_id = (select auth.uid()) and (select private.my_role()) is not null)
    or (select private.is_admin())
  );
create policy alerts_mark_read on public.alerts for update to authenticated
  using (farmer_id = (select auth.uid()) and (select private.my_role()) is not null)
  with check (farmer_id = (select auth.uid()));

-- devices: read if you can see the parcel; admin edits. New devices are made
-- by a server function (it creates the key).
create policy devices_read on public.devices for select to authenticated
  using (private.can_see_parcel(parcel_id));
create policy devices_admin_update on public.devices for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy devices_admin_delete on public.devices for delete to authenticated
  using ((select private.is_admin()));

-- sensor_readings: read if you can see the device's parcel. Written only by the server.
create policy sensor_readings_read on public.sensor_readings for select to authenticated
  using (
    exists (
      select 1 from public.devices d
      where d.id = device_id and private.can_see_parcel(d.parcel_id)
    )
  );

-- inspections: NOT visible to farmers.
create policy inspections_read on public.inspections for select to authenticated
  using (
    (select private.is_admin())
    or (inspector_id = (select auth.uid()) and (select private.my_role()) is not null)
    or (
      (select private.my_role()) = 'moderator'
      and private.can_see_parcel(parcel_id)
    )
  );
-- An inspector adds inspections only for himself, on parcels assigned to him,
-- with a photo in his own folder. (The GPS check is in the logic file.)
create policy inspections_insert on public.inspections for insert to authenticated
  with check (
    (select private.my_role()) = 'inspector'
    and inspector_id = (select auth.uid())
    and private.can_see_parcel(parcel_id)
    and (storage.foldername(photo_path))[1] = (select auth.uid())::text
    and verified_by is null and verified_at is null
  );
-- Only the admin verifies (or corrects) inspections.
create policy inspections_admin_update on public.inspections for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy inspections_admin_delete on public.inspections for delete to authenticated
  using ((select private.is_admin()));

-- Storage: private bucket for inspector photos ------------------------------
-- Files go in a folder named after the inspector's user id: <user-id>/<file>.jpg

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inspection-photos', 'inspection-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy inspection_photos_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'inspection-photos'
    and (select private.my_role()) = 'inspector'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy inspection_photos_read on storage.objects for select to authenticated
  using (
    bucket_id = 'inspection-photos'
    and (
      ((storage.foldername(objects.name))[1] = (select auth.uid())::text
        and (select private.my_role()) is not null)
      or (select private.is_admin())
      or (
        (select private.my_role()) = 'moderator'
        and exists (
          select 1 from public.inspections i
          where i.photo_path = objects.name and private.can_see_parcel(i.parcel_id)
        )
      )
    )
  );

create policy inspection_photos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'inspection-photos' and (select private.is_admin()));

-- Storage: private bucket for the original KML files (admin only) ----------

insert into storage.buckets (id, name, public, file_size_limit)
values ('farm-kml', 'farm-kml', false, 10485760)
on conflict (id) do nothing;

create policy farm_kml_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'farm-kml' and (select private.is_admin()));
create policy farm_kml_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'farm-kml' and (select private.is_admin()));
create policy farm_kml_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'farm-kml' and (select private.is_admin()));
