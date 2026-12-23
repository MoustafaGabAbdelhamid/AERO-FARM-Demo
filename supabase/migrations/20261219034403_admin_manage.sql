-- Admin management (add / edit / delete).
--  1. A person's role and username can't be changed from the app (the username is their login).
--  2. Deleting a farm, in steps: a big farm has hundreds of thousands of result rows, more than one
--     request may delete within the 8-second limit, so the app calls the step until it says done.
--  3. Deleting a report request with its reports; returns the photo paths so the app removes the files.

-- 1. Role and username stay as they were made ----------------------------------------------------

create or replace function private.profiles_lock_role_username()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- No user id = the server (the manage-person function) or the SQL editor.
  if (select auth.uid()) is not null
     and (new.role is distinct from old.role or new.username is distinct from old.username) then
    raise exception 'role_or_username_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.profiles_lock_role_username() from public, anon, authenticated;

create trigger profiles_lock_role_username
before update of role, username on public.profiles
for each row execute function private.profiles_lock_role_username();

-- 2. Delete a farm, one step at a time -----------------------------------------------------------

create or replace function public.admin_delete_farm_step(p_farm uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function public.admin_delete_farm_step(uuid) from public, anon;
grant execute on function public.admin_delete_farm_step(uuid) to authenticated;

-- 3. Delete a report request (any state) with its reports ---------------------------------------

create or replace function public.admin_delete_request(p_request uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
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

revoke all on function public.admin_delete_request(uuid) from public, anon;
grant execute on function public.admin_delete_request(uuid) to authenticated;
