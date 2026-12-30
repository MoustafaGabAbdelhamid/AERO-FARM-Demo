-- All 27 governorates. The ones that are there keep their number.
insert into public.governorates (name_en, name_ar)
select v.en, v.ar from (values
  ('Alexandria', 'الإسكندرية'), ('Aswan', 'أسوان'), ('Asyut', 'أسيوط'), ('Beheira', 'البحيرة'), ('Beni Suef', 'بني سويف'), ('Cairo', 'القاهرة'),
  ('Dakahlia', 'الدقهلية'), ('Damietta', 'دمياط'), ('Faiyum', 'الفيوم'), ('Gharbia', 'الغربية'), ('Giza', 'الجيزة'), ('Ismailia', 'الإسماعيلية'),
  ('Kafr El Sheikh', 'كفر الشيخ'), ('Luxor', 'الأقصر'), ('Matrouh', 'مطروح'), ('Minya', 'المنيا'), ('Monufia', 'المنوفية'), ('New Valley', 'الوادي الجديد'),
  ('North Sinai', 'شمال سيناء'), ('Port Said', 'بورسعيد'), ('Qalyubia', 'القليوبية'), ('Qena', 'قنا'), ('Red Sea', 'البحر الأحمر'), ('Sharqia', 'الشرقية'),
  ('Sohag', 'سوهاج'), ('South Sinai', 'جنوب سيناء'), ('Suez', 'السويس')) as v (en, ar)
where not exists (select 1 from public.governorates g where g.name_ar = v.ar or g.name_en = v.en);

-- Did it get worse since the clear picture before this one? A week under clouds doesn't count, and neither
-- does a field between two crops.
create function private.rank_of(p_state public.health_state, p_score real) returns integer
    language sql immutable
    set search_path to ''
    as $$ select case p_state when 'healthy' then 0 when 'not_healthy' then 2 end + private.level_of(p_state, p_score) $$;

drop function public.current_states(uuid);
create function public.current_states(p_parcel uuid default null)
    returns table (parcel_id uuid, horizon public.horizon, status public.health_state, main_cause text, score real, vegetation real, chlorophyll real, water real,
                   salinity real, week_start date, picture_date date, source public.run_source, clouds boolean, worse boolean)
    language sql stable security definer
    set search_path to ''
    as $$
  select s.parcel_id, s.horizon, s.status, s.main_cause, s.score, s.vegetation, s.chlorophyll, s.water, s.salinity, c.week_start, c.picture_date, c.source, c.clouds,
         s.horizon = 'now' and coalesce(private.rank_of(s.status, s.score) > before.rank, false)
  from private.current_weeks c
  join public.parcel_status s on s.parcel_id = c.parcel_id and s.run_id = c.run_id
  left join lateral (
    select private.rank_of(b.status, b.score) as rank
    from public.parcel_status b join public.weekly_runs r on r.id = b.run_id and r.is_published
    where b.parcel_id = c.parcel_id and b.horizon = 'now' and b.status <> 'no_data' and r.week_start < c.week_start
    order by r.week_start desc, r.created_at desc limit 1
  ) before on s.horizon = 'now'
  where (select private.reads_results())
    and (p_parcel is null or c.parcel_id = p_parcel)
    and c.parcel_id in (select private.my_parcels());
$$;
revoke all on function public.current_states(uuid) from public;
grant execute on function public.current_states(uuid) to person;

-- Who never logged in?
alter table public.profiles add column last_login_at timestamptz;
update public.profiles p set last_login_at = (select max(s."updatedAt") from login.session s where s."userId" = p.id);
grant select (last_login_at, must_choose_password) on public.profiles to person;
