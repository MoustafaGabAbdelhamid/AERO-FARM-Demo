-- What the worker and the backup remember.
create table upkeep.days (day date primary key, ran_at timestamptz not null default now()); -- the daily checks ran
create table upkeep.backups (made_at timestamptz primary key default now(), bytes bigint not null, fetched_at timestamptz);

-- Errors of the apps and the backend in one place. The same error is one row with a count. It holds no
-- names, passwords, phone numbers, places or photos: the backend cleans every text first.
create table upkeep.errors (
  id bigint generated always as identity primary key,
  source text not null check (source in ('backend', 'worker', 'web', 'phone')),
  version text not null default '',
  what text not null,
  place text not null default '',
  times integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (source, version, what, place)
);
