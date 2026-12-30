-- The language belongs to the person. Nobody could choose it before, so it is not known yet: the first phone
-- they log in on tells it.
alter table public.profiles alter column language drop not null;
alter table public.profiles alter column language drop default;
update public.profiles set language = null;

-- Who can see a farm, for the farm's page.
create function public.farm_people(p_farm uuid) returns table (person uuid, name text, name_en text, role public.app_role, parcels integer)
    language sql stable security definer
    set search_path to ''
    as $$
  select pr.id, pr.full_name, pr.name_en, pr.role, case when bool_or(a.parcel_id is null) then null else count(*)::integer end
  from public.assignments a join public.profiles pr on pr.id = a.profile_id and pr.is_active
  where a.farm_id = p_farm and (select private.is_admin())
  group by pr.id order by pr.full_name;
$$;
grant execute on function public.farm_people(uuid) to person;
