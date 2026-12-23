-- AERO-FARM database: alerts for newly assigned farmers (6)
-- Alerts are made when a new week arrives. A farmer assigned to a parcel in the
-- middle of a week would otherwise wait until next week, so: when a farmer gets a
-- parcel, this week's alerts for that parcel are made for him straight away.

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
  order by r.week_start desc, r.created_at desc
  limit 1;

  if v_run is not null then
    -- Recomputes this parcel's status for the newest week and adds any missing alerts.
    perform private.refresh_parcel_status(v_run, array[new.parcel_id]);
  end if;
  return null;
end;
$$;

create trigger assignments_make_alerts
after insert on public.assignments
for each row execute function private.assignments_make_alerts();

revoke all on function private.assignments_make_alerts() from public, anon, authenticated;
