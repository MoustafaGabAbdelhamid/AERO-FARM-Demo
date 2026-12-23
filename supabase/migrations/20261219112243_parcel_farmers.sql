-- The farmer(s) on each parcel of a farm, for the moderator's parcel list.
-- Moderators can't read people's profiles, so this gives only the names of farmers who were
-- given a parcel that the caller can already see. Moderators and admins only.

create or replace function public.parcel_farmers(p_farm uuid)
returns table (parcel_id uuid, farmer_name text)
language sql stable security definer set search_path = ''
as $$
  select pa.id, pr.full_name
  from public.parcels pa
  join public.assignments a
    on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr
    on pr.id = a.profile_id and pr.role = 'farmer' and pr.is_active
  where pa.farm_id = p_farm
    and (select private.my_role()) in ('moderator', 'admin')
    and (select private.can_see_parcel(pa.id))
  order by pa.id, pr.full_name;
$$;

revoke all on function public.parcel_farmers(uuid) from public, anon;
grant execute on function public.parcel_farmers(uuid) to authenticated;
