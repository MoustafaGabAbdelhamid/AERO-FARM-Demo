-- Crop health is the moderators' work; the admin doesn't see it (ADR 0006). One rule used to answer two
-- questions. Now results are read by moderators only, and names and owners by moderators and the admin.
create function private.reads_names() returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select coalesce(private.my_role() in ('moderator', 'admin'), false) $$;
grant execute on function private.reads_names() to person;

create or replace function private.reads_results() returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select coalesce(private.my_role() = 'moderator', false) $$;

create or replace function private.name_of(p_profile uuid) returns text
    language sql stable security definer
    set search_path to ''
    as $$ select full_name from public.profiles where id = p_profile and ((select private.reads_names()) or id = (select private.person())) $$;
create or replace function private.name_en_of(p_profile uuid) returns text
    language sql stable security definer
    set search_path to ''
    as $$ select name_en from public.profiles where id = p_profile and ((select private.reads_names()) or id = (select private.person())) $$;

create or replace function public.parcel_owners(p_farm uuid) returns table (parcel_id uuid, owner_id uuid, name text, name_en text)
    language sql stable security definer
    set search_path to ''
    as $$
  select pa.id, pr.id, pr.full_name, pr.name_en
  from public.parcels pa
  join public.assignments a on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
  join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
  where pa.farm_id = p_farm and (select private.reads_names()) and pa.id in (select private.my_parcels())
  order by pa.id, pr.full_name;
$$;

-- A farm owner's alerts tell the parcel's state.
alter policy alerts_read on public.alerts
  using (owner_id = (select private.person()) and (select private.my_role()) = 'farm_owner' and parcel_id in (select private.my_parcels()));
