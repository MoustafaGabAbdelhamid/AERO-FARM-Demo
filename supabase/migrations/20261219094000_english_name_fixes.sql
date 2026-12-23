-- English names, corrected by the admin.
-- Names (farms, parcels, people, sensors) are typed in Arabic. In English the app writes them in
-- English letters by itself (مزرعة الأمل -> Al-Amal Farm). When that guess is wrong, the admin types
-- the right English once; it is kept here, keyed by the Arabic name, and used everywhere that name shows.

create table public.name_fixes (
  ar text primary key check (length(ar) between 1 and 120),
  en text not null check (length(btrim(en)) between 1 and 120),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.name_fixes enable row level security;

-- Everyone logged in reads them (they are only spellings of names); only the admin writes.
create policy name_fixes_read on public.name_fixes
  for select to authenticated
  using (true);

create policy name_fixes_admin_insert on public.name_fixes
  for insert to authenticated
  with check ((select private.is_admin()));

create policy name_fixes_admin_update on public.name_fixes
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy name_fixes_admin_delete on public.name_fixes
  for delete to authenticated
  using ((select private.is_admin()));

revoke all on public.name_fixes from public, anon;
grant select, insert, update, delete on public.name_fixes to authenticated;
