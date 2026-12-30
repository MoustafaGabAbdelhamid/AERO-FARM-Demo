-- A small picture of each farm from our own satellite data, for the phone's map without internet. The map
-- provider's pictures may not be saved; these may.
create table public.farm_pictures (
  farm_id uuid primary key references public.farms (id) on delete cascade,
  day date not null,
  south double precision not null,
  west double precision not null,
  north double precision not null,
  east double precision not null,
  image bytea not null -- PNG, one dot for about 10 m
);
alter table public.farm_pictures enable row level security;
grant select on public.farm_pictures to person;
create policy farm_pictures_read on public.farm_pictures for select to person using (farm_id in (select private.my_farms()));
