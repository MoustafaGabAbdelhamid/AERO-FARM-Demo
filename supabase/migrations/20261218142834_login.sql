-- AERO-FARM database: login support (5)
-- Login works with one-time codes made by the admin (server function create-login-code)
-- and used once on a phone (server function redeem-code). Only the server functions,
-- which use the secret key, touch login_codes and login_attempts.

-- Codes are looked up by their hash.
create index if not exists login_codes_hash_idx on public.login_codes (code_hash);

-- When a code is used on a new phone, every older login of that person ends
-- (refresh tokens stop working, so the old phone is logged out within the hour).
create or replace function public.end_user_sessions(p_user uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  with d as (delete from auth.sessions where user_id = p_user returning 1)
  select count(*)::integer from d;
$$;

-- Only the server (secret key) may call it; never the app.
revoke all on function public.end_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.end_user_sessions(uuid) to service_role;
