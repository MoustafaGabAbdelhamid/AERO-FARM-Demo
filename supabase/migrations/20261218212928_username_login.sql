-- AERO-FARM database: normal login with a username and password (replaces the one-time codes).
--
-- How it works now:
--   * The admin adds a person in the app. The server function manage-person makes the login
--     account and a random starting password, shown once to the admin.
--   * The person logs in with username + password on any phone, and stays logged in.
--   * A forgotten password: the admin makes a new one (their old logins end).
--   * Behind the scenes the login account's e-mail is <username>@people.aerofarm.invalid
--     (".invalid" can never receive mail); nobody types or sees it.
--   * There is one fixed admin account, made by hand in the Supabase dashboard (see the
--     project notes). The app never makes admins.

-- 1. Usernames ---------------------------------------------------------------------------

alter table public.profiles add column username text;

-- Existing people get a username from their name: "Demo Farmer" -> "demo.farmer"
-- (with a number added if two names give the same username).
with base as (
  select id,
         coalesce(nullif(trim(both '.' from regexp_replace(lower(full_name), '[^a-z0-9]+', '.', 'g')), ''), 'user') as u
  from public.profiles
),
numbered as (
  select id, u, row_number() over (partition by u order by id) as n from base
)
update public.profiles p
   set username = case when n.n = 1 then n.u else n.u || n.n end
  from numbered n
 where n.id = p.id;

update auth.users u
   set email = p.username || '@people.aerofarm.invalid'
  from public.profiles p
 where p.id = u.id;

alter table public.profiles
  alter column username set not null,
  add constraint profiles_username_format check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  add constraint profiles_username_key unique (username);

-- The app may read the username (the admin shows it; everyone sees their own).
grant select (username) on public.profiles to authenticated;

-- 2. The phone lock and the one-time codes are gone ---------------------------------------

alter table public.profiles drop column device_id, drop column device_bound_at;
drop table public.login_attempts;
drop table public.login_codes;
