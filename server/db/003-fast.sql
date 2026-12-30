-- The access rules ask once which parcels a person may see, instead of once for every row. The answer is
-- the same as private.can_see_parcel; with many parcels the first page is many times faster.
create function private.my_parcels() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select pa.id
  from public.parcels pa
  where (select private.is_admin())
     or exists (
          select 1
          from public.assignments a
          join public.profiles p on p.id = a.profile_id and p.is_active
          where a.farm_id = pa.farm_id
            and a.profile_id = (select private.person())
            and (a.parcel_id is null or a.parcel_id = pa.id));
$$;
grant execute on function private.my_parcels() to person;

alter policy parcels_read on public.parcels using (id in (select private.my_parcels()));
alter policy parcel_pixels_read on public.parcel_pixels using (parcel_id in (select private.my_parcels()));
alter policy parcel_status_read on public.parcel_status
  using (parcel_id in (select private.my_parcels()) and exists (select 1 from public.weekly_runs r where r.id = parcel_status.run_id));
alter policy pixel_results_read on public.pixel_results
  using (parcel_id in (select private.my_parcels()) and exists (select 1 from public.weekly_runs r where r.id = pixel_results.run_id));
