-- AERO-FARM database: a harmless question for the daily keep-awake job
-- Supabase can pause a free project after a week with little use. A small job on GitHub
-- (.github/workflows/keep-awake.yml) calls this a few times a day from outside.
-- It only answers with the database's clock: no table is read and nothing is written.
-- This is the one thing a visitor who is not logged in may call.

create function public.keep_awake()
returns timestamptz
language sql stable security invoker set search_path = ''
as $$
  select pg_catalog.now();
$$;

revoke all on function public.keep_awake() from public;
grant execute on function public.keep_awake() to anon;
