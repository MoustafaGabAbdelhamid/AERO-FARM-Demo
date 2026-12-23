-- AERO-FARM database: the cloud gets the satellite pictures by itself.
--
--   * A new farm, or the admin's "Get new pictures", puts the farm on the job list (sat_jobs) and
--     wakes the server function "satellite". The phone can be closed: nothing runs on it.
--   * The function takes a job, reads its weeks one by one, and shows them all together at the end.
--     A request may only run for about two minutes, so it works in rounds: it stops in time, wakes
--     itself again and continues where it was.
--   * Every minute the scheduler wakes it if a job was left unfinished (a dropped connection).
--   * Every day at 16:00 UTC (18:00 in Egypt in winter) every farm on the list is checked for new pictures.
--
-- A farm joins the list the first time its pictures are asked for. A farm with only the real
-- model's results is left alone until the admin asks.

create extension if not exists pg_cron with schema pg_catalog;

-- 1. How to call the function ------------------------------------------------------------------
-- The secret key is made here by the database, and never leaves the server. The address and the
-- public app key differ between the local copy and the cloud, so they are filled in by hand once:
--   update private.sat_settings set function_url = '...', app_key = '...';

create table private.sat_settings (
  only_row boolean primary key default true check (only_row),
  function_url text,
  app_key text,
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into private.sat_settings default values;
alter table private.sat_settings enable row level security;
revoke all on private.sat_settings from public, anon, authenticated;

create function private.sat_wake()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s private.sat_settings;
begin
  select * into s from private.sat_settings;
  if s.function_url is null then
    raise warning 'private.sat_settings.function_url is not filled in';
    return;
  end if;
  perform net.http_post(
    url := s.function_url,
    body := '{"work": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', s.app_key, 'x-satellite-key', s.secret),
    timeout_milliseconds := 10000);
end;
$$;

create function public.sat_key_ok(p_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.sat_settings where secret = p_key);
$$;

-- 2. The job list ------------------------------------------------------------------------------

create table public.sat_jobs (
  farm_id uuid primary key references public.farms (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'reading', 'done', 'failed')),
  todo date[] not null default '{}',        -- Mondays still to read, oldest first
  weeks_total integer not null default 0,
  new_weeks integer,                        -- how many weeks the last finished round added
  tries integer not null default 0,         -- failed tries in a row
  busy_until timestamptz,                   -- a function is on it until then
  asked_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.sat_jobs enable row level security;
revoke all on public.sat_jobs from public, anon, authenticated;
grant select on public.sat_jobs to authenticated;
create policy sat_jobs_admin_read on public.sat_jobs for select to authenticated
using ((select private.is_admin()));

-- The admin asks for a farm's pictures.
create function public.admin_get_pictures(p_farm uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.farms where id = p_farm) then
    raise exception 'No such farm' using errcode = 'no_data_found';
  end if;
  insert into public.sat_jobs as j (farm_id) values (p_farm)
  on conflict (farm_id) do update
    set state = 'waiting', tries = 0, busy_until = null, asked_at = now()
    where j.state in ('done', 'failed');      -- already on its way: leave it
  perform private.sat_wake();
end;
$$;
revoke all on function public.admin_get_pictures(uuid) from public, anon;
grant execute on function public.admin_get_pictures(uuid) to authenticated;

-- 3. What the function calls (only the server can) ---------------------------------------------

-- Take the next job: { farm, weeks }, or nothing.
create function public.sat_claim()
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  j public.sat_jobs;
  v_monday date := date_trunc('week', now() at time zone 'Africa/Cairo')::date;
  v_from date;
begin
  select * into j from public.sat_jobs
  where state in ('waiting', 'reading') and (busy_until is null or busy_until < now())
  order by asked_at
  limit 1
  for update skip locked;
  if not found then
    return null;
  end if;

  if j.state = 'waiting' then
    -- From the newest week it has (again, in case a clearer picture came), at most 13 weeks back.
    select max(r.week_start) into v_from
    from public.weekly_runs r
    where r.is_published
      and exists (select 1 from public.parcel_status s join public.parcels p on p.id = s.parcel_id
                  where s.run_id = r.id and p.farm_id = j.farm_id);
    v_from := greatest(coalesce(v_from, v_monday - 84), v_monday - 84);
    j.todo := array(select d::date from generate_series(v_from::timestamp, v_monday::timestamp, interval '7 days') d order by d);
    j.weeks_total := cardinality(j.todo);
  end if;

  update public.sat_jobs
     set state = 'reading', todo = j.todo, weeks_total = j.weeks_total, busy_until = now() + interval '3 minutes'
   where farm_id = j.farm_id;
  return json_build_object('farm', j.farm_id, 'weeks', j.todo);
end;
$$;

-- A week is finished (read, cloudy, or nothing new).
create function public.sat_week_done(p_farm uuid, p_week date)
returns void
language sql security definer set search_path = ''
as $$
  update public.sat_jobs
     set todo = array_remove(todo, p_week), tries = 0, busy_until = now() + interval '3 minutes'
   where farm_id = p_farm;
$$;

-- Out of time: hand the job to the next round.
create function public.sat_next_round(p_farm uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.sat_jobs set busy_until = null where farm_id = p_farm;
  perform private.sat_wake();
end;
$$;

create function public.sat_job_done(p_farm uuid, p_new integer)
returns void
language sql security definer set search_path = ''
as $$
  update public.sat_jobs
     set state = 'done', todo = '{}', new_weeks = p_new, tries = 0, busy_until = null, finished_at = now()
   where farm_id = p_farm;
$$;

-- Something failed: try again a little later, and give up after 6 times in a row (until tomorrow).
create function public.sat_job_failed(p_farm uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.sat_jobs
     set tries = tries + 1,
         state = case when tries + 1 >= 6 then 'failed' else state end,
         busy_until = case when tries + 1 >= 6 then null else now() + interval '1 minute' end,
         finished_at = case when tries + 1 >= 6 then now() else finished_at end
   where farm_id = p_farm;
$$;

do $$
declare
  f text;
begin
  foreach f in array array['sat_key_ok(text)', 'sat_claim()', 'sat_week_done(uuid, date)', 'sat_next_round(uuid)',
                           'sat_job_done(uuid, integer)', 'sat_job_failed(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end;
$$;

-- 4. The schedule ------------------------------------------------------------------------------

create function private.sat_continue()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.sat_jobs
             where state in ('waiting', 'reading') and (busy_until is null or busy_until < now())) then
    perform private.sat_wake();
  end if;
end;
$$;

create function private.sat_daily()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.sat_jobs set state = 'waiting', tries = 0, busy_until = null, asked_at = now()
  where state in ('done', 'failed');
  perform private.sat_continue();
end;
$$;

revoke all on function private.sat_wake() from public, anon, authenticated;
revoke all on function private.sat_continue() from public, anon, authenticated;
revoke all on function private.sat_daily() from public, anon, authenticated;

select cron.schedule('satellite-continue', '* * * * *', 'select private.sat_continue()');
select cron.schedule('satellite-daily', '0 16 * * *', 'select private.sat_daily()');
-- The scheduler keeps a line for every run; keep only a week of them.
select cron.schedule('satellite-tidy', '30 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
