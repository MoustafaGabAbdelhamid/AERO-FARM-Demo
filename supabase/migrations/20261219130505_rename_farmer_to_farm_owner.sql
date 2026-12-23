-- AERO-FARM database: "farmer" is now "farm owner" everywhere.
--
--   * The role value farmer -> farm_owner. Saved people keep their role (Postgres renames the
--     value in place); the security rules follow by themselves.
--   * alerts.farmer_id -> alerts.owner_id (its index and keys renamed with it).
--   * parcel_farmers() -> parcel_owners(), answering (parcel_id, owner_name).
--   * The functions that had 'farmer' written inside them are written again with the new words.
--   * Demo people: names مزارع N -> مالك مزرعة N, usernames farmer1, farmer2, ... -> owner1, owner2, ...
--     (only that exact form; passwords unchanged).

-- 1. The role value ---------------------------------------------------------------------------

alter type public.app_role rename value 'farmer' to 'farm_owner';

-- 2. Alerts column ----------------------------------------------------------------------------

alter table public.alerts rename column farmer_id to owner_id;
alter index public.alerts_farmer_idx rename to alerts_owner_idx;
alter table public.alerts rename constraint alerts_farmer_id_fkey to alerts_owner_id_fkey;
alter table public.alerts
  rename constraint alerts_run_id_parcel_id_farmer_id_kind_key to alerts_run_id_parcel_id_owner_id_kind_key;

-- 3. Functions with the old words inside ------------------------------------------------------

create or replace function private.refresh_parcel_status(p_run uuid, p_parcels uuid[])
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  delete from public.parcel_status
  where run_id = p_run and parcel_id = any (p_parcels);

  insert into public.parcel_status
    (run_id, parcel_id, horizon, status, worst_share, no_data_share, main_cause, pixel_count)
  with px as (
    select r.parcel_id, h.horizon,
           case h.horizon when 'now' then r.now when 'week_1' then r.week_1 else r.week_2 end as lbl,
           r.vigor, r.water, r.nutrition, r.disease, r.salinity, r.bare
    from public.pixel_results r
    cross join unnest(enum_range(null::public.horizon)) as h(horizon)
    where r.run_id = p_run and r.parcel_id = any (p_parcels)
  ),
  counts as (
    select parcel_id, horizon,
           count(*) as total,
           count(*) filter (where lbl is null or lbl = 'no_data') as nd,
           count(*) filter (where lbl in ('healthy', 'watch', 'stressed', 'critical')) as valid,
           count(*) filter (where lbl = 'critical') as c,
           count(*) filter (where lbl = 'stressed') as s,
           count(*) filter (where lbl = 'watch') as w,
           count(*) filter (where lbl = 'healthy') as h
    from px
    group by parcel_id, horizon
  ),
  decided as (
    select c.*,
           case
             when c.nd::real / c.total > 0.5 then 'no_data'
             when c.valid = 0 then 'not_planted'
             when c.c >= 0.1 * c.valid then 'critical'
             when c.s >= 0.1 * c.valid then 'stressed'
             when c.w >= 0.1 * c.valid then 'watch'
             else 'healthy'
           end::public.health_label as status
    from counts c
  )
  select p_run, d.parcel_id, d.horizon, d.status,
         case d.status
           when 'critical' then d.c::real / d.valid
           when 'stressed' then d.s::real / d.valid
           when 'watch' then d.w::real / d.valid
           when 'healthy' then d.h::real / d.valid
         end,
         d.nd::real / d.total,
         case when d.status in ('watch', 'stressed', 'critical') then (
           select cause from (
             select 'vigor' as cause, avg(px.vigor) as score from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'water', avg(px.water) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'nutrition', avg(px.nutrition) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'disease', avg(px.disease) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
             union all select 'salinity', avg(px.salinity) from px
               where px.parcel_id = d.parcel_id and px.horizon = d.horizon and px.lbl = d.status
           ) scores
           where score is not null and score > 0
           order by score desc
           limit 1
         ) end,
         d.total
  from decided d;

  -- Alerts only for the newest published week.
  if exists (
    select 1 from public.weekly_runs r
    where r.id = p_run and r.is_published
      and not exists (
        select 1 from public.weekly_runs n
        where n.is_published and n.week_start > r.week_start
      )
  ) then
    insert into public.alerts (run_id, parcel_id, owner_id, kind, status, main_cause)
    select ps.run_id, ps.parcel_id, a.profile_id,
           case
             when ps.horizon = 'week_1' then 'forecast_critical'
             when ps.status = 'critical' then 'now_critical'
             else 'now_stressed'
           end::public.alert_kind,
           ps.status, ps.main_cause
    from public.parcel_status ps
    join public.parcels pa on pa.id = ps.parcel_id
    join public.assignments a
      on a.farm_id = pa.farm_id and (a.parcel_id is null or a.parcel_id = pa.id)
    join public.profiles pr on pr.id = a.profile_id and pr.role = 'farm_owner' and pr.is_active
    where ps.run_id = p_run
      and ps.parcel_id = any (p_parcels)
      and (
        (ps.horizon = 'now' and ps.status in ('stressed', 'critical'))
        or (ps.horizon = 'week_1' and ps.status = 'critical')
      )
    on conflict (run_id, parcel_id, owner_id, kind) do nothing;
  end if;
end;
$function$;

create or replace function private.assignments_make_alerts()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_run uuid;
begin
  if new.parcel_id is null or private.role_of(new.profile_id) <> 'farm_owner' then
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
$function$;

create or replace function private.alerts_push()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  join public.profiles pr on pr.id = n.owner_id and pr.is_active
  join public.push_tokens t on t.profile_id = n.owner_id;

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
$function$;

-- 4. Farm owner names per parcel (moderators and admins only) ----------------------------------

drop function public.parcel_farmers(uuid);

create function public.parcel_owners(p_farm uuid)
 returns table(parcel_id uuid, owner_name text)
 language sql
 stable security definer
 set search_path to ''
as $function$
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
$function$;

revoke execute on function public.parcel_owners(uuid) from public, anon;
grant execute on function public.parcel_owners(uuid) to authenticated;

-- 5. Demo people: names and usernames ----------------------------------------------------------

update public.profiles
   set full_name = regexp_replace(full_name, '^مزارع', 'مالك مزرعة')
 where role = 'farm_owner' and full_name ~ '^مزارع( |[0-9]|$)';

update public.profiles
   set username = regexp_replace(username, '^farmer([0-9]+)$', 'owner\1')
 where role = 'farm_owner' and username ~ '^farmer[0-9]+$';

-- The login e-mail behind each username (nobody sees it) follows the new username.
update auth.users u
   set email = p.username || '@people.aerofarm.invalid'
  from public.profiles p
 where p.id = u.id
   and p.role = 'farm_owner'
   and u.email like '%@people.aerofarm.invalid'
   and u.email <> p.username || '@people.aerofarm.invalid';
