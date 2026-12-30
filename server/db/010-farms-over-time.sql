-- 1. An alert outlives the week it came from: a clearer picture of the same week replaces the week, not what
--    the owner already did about it.
alter table public.alerts alter column run_id drop not null;
alter table public.alerts drop constraint alerts_run_id_fkey;
alter table public.alerts add constraint alerts_run_id_fkey foreign key (run_id) references public.weekly_runs (id) on delete set null;

-- 2. again: read all 13 weeks once more, because a parcel is new or has another border.
alter table public.sat_jobs add column again boolean not null default false;
CREATE OR REPLACE FUNCTION public.sat_claim() RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    v_from := case when j.again then v_monday - 84 else greatest(coalesce(v_from, v_monday - 84), v_monday - 84) end;
    j.todo := array(select d::date from generate_series(v_from::timestamp, v_monday::timestamp, interval '7 days') d order by d);
    -- A farm with the final model's results gets no more weeks of the trial model.
    if exists (select 1 from public.weekly_runs r where r.is_published and r.source = 'model'
               and exists (select 1 from public.parcel_status s join public.parcels p on p.id = s.parcel_id where s.run_id = r.id and p.farm_id = j.farm_id)) then
      j.todo := '{}';
    end if;
    j.weeks_total := cardinality(j.todo);
  end if;

  update public.sat_jobs
     set state = 'reading', todo = j.todo, weeks_total = j.weeks_total, busy_until = now() + interval '3 minutes'
   where farm_id = j.farm_id;
  return json_build_object('farm', j.farm_id, 'weeks', j.todo);
end;
$$;

CREATE OR REPLACE FUNCTION public.sat_start(p_farm uuid, p_picture date, p_ground integer[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_week date := date_trunc('week', p_picture)::date;
  v_run uuid;
begin
  if exists (select 1 from public.weekly_runs r
             where r.week_start = v_week and r.is_published
               and (r.source = 'model' or (r.source = 'ndvi_rule' and r.picture_date = p_picture
                                          and not exists (select 1 from public.sat_jobs j where j.farm_id = p_farm and j.again)))
               and exists (select 1 from public.parcel_status s join public.parcels p on p.id = s.parcel_id
                           where s.run_id = r.id and p.farm_id = p_farm)) then
    return null;
  end if;
  -- What an interrupted try left behind.
  delete from public.weekly_runs where farm_id = p_farm and week_start = v_week and not is_published;
  insert into public.weekly_runs (farm_id, week_start, picture_date, source, model_version, is_published)
  values (p_farm, v_week, p_picture, 'ndvi_rule', 'double-1', false)
  returning id into v_run;
  insert into private.sat_bands (run_id, band, light) values (v_run, 'scl', p_ground);
  return v_run;
end;
$$;

CREATE OR REPLACE FUNCTION public.sat_job_done(p_farm uuid, p_new integer) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.sat_jobs
     set state = 'done', todo = '{}', again = false, new_weeks = p_new, tries = 0, busy_until = null, finished_at = now()
   where farm_id = p_farm;
$$;

CREATE OR REPLACE FUNCTION private.load_model_run(p_farm uuid, p_picture date, p_model text, p_parcels jsonb, p_sections jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_run uuid;
  v_week date := date_trunc('week', p_picture)::date;
  v_ids uuid[];
  v_px integer;
begin
  select array_agg(p.id) into v_ids from public.parcels p where p.farm_id = p_farm;
  if (select count(*) from jsonb_array_elements(p_parcels) e
      where not exists (select 1 from public.parcels p where p.farm_id = p_farm and p.name = e ->> 'name')) > 0 then
    raise exception 'The file has parcels that are not on this farm';
  end if;

  insert into public.weekly_runs (week_start, picture_date, source, model_version)
  values (v_week, p_picture, 'model', p_model)
  returning id into v_run;
  -- The week's earlier result goes, but not what belongs to its picture: the values of the light stay.
  update private.model_inputs i set run_id = v_run from public.weekly_runs r
  where r.id = i.run_id and r.week_start = v_week and r.is_published and i.parcel_id = any (v_ids);
  delete from public.weekly_runs r
  where r.week_start = v_week and r.id <> v_run
    and exists (select 1 from public.parcel_status s where s.run_id = r.id and s.parcel_id = any (v_ids));

  perform set_config('aerofarm.parcel_results_given', 'yes', true);
  insert into public.pixel_results
    (run_id, parcel_id, pixel_x, pixel_y, now, week_1, week_2, cause, cause_week_1, cause_week_2,
     score, vegetation, chlorophyll, water, salinity)
  select v_run, p.id,
         (floor(extensions.st_x(c.pt) / 10) * 10 + 5)::integer,
         (floor(extensions.st_y(c.pt) / 10) * 10 + 5)::integer,
         (e ->> 3)::public.health_state, (e ->> 4)::public.health_state, (e ->> 5)::public.health_state,
         e ->> 6, e ->> 7, e ->> 8,
         (e ->> 9)::real, (e ->> 10)::real, (e ->> 11)::real, (e ->> 12)::real, (e ->> 13)::real
  from jsonb_array_elements(p_sections) e
  join public.parcels p on p.farm_id = p_farm and p.name = e ->> 0
  cross join lateral (
    select extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(
             (e ->> 1)::double precision, (e ->> 2)::double precision), 4326), p.utm_epsg) as pt
  ) c;
  get diagnostics v_px = row_count;
  perform set_config('aerofarm.parcel_results_given', '', true);
  if v_px <> jsonb_array_length(p_sections) then
    raise exception 'Only % of % squares could be loaded', v_px, jsonb_array_length(p_sections);
  end if;

  insert into public.parcel_status
    (run_id, parcel_id, horizon, status, main_cause, no_data_share, pixel_count,
     score, vegetation, chlorophyll, water, salinity)
  select v_run, p.id, h.horizon,
         (e ->> h.st)::public.health_state, e ->> h.cs, 0,
         (select count(*) from public.pixel_results x where x.run_id = v_run and x.parcel_id = p.id),
         case when h.horizon = 'now' then (e ->> 'score')::real end,
         case when h.horizon = 'now' then (e ->> 'veg')::real end,
         case when h.horizon = 'now' then (e ->> 'chl')::real end,
         case when h.horizon = 'now' then (e ->> 'wat')::real end,
         case when h.horizon = 'now' then (e ->> 'sal')::real end
  from jsonb_array_elements(p_parcels) e
  join public.parcels p on p.farm_id = p_farm and p.name = e ->> 'name'
  cross join (values ('now'::public.horizon, 'state', 'cause'),
                     ('week_1'::public.horizon, 'state_1', 'cause_1'),
                     ('week_2'::public.horizon, 'state_2', 'cause_2')) as h(horizon, st, cs);

  perform private.make_parcel_alerts(v_run, v_ids);
  return jsonb_build_object('run', v_run, 'squares', v_px, 'parcels', jsonb_array_length(p_parcels));
end;
$$;

-- 3. One border, or one parcel more, without the whole farm --------------------------------------------------------------
create function private.shape_of(p_shape json) returns extensions.geometry
    language sql immutable
    set search_path to ''
    as $$
  select extensions.st_multi(extensions.st_collectionextract(extensions.st_makevalid(extensions.st_force2d(extensions.st_setsrid(extensions.st_geomfromgeojson(p_shape), 4326))), 3))
$$;

-- What a new border would mean, before it is saved. p_parcel null: for a new parcel.
create function private.border_check(p_farm uuid, p_parcel uuid, p_shape json) returns json
    language sql stable
    set search_path to ''
    as $$
  with g as (select private.shape_of(p_shape) as geom),
  z as (select g.geom, private.utm_epsg(extensions.st_x(extensions.st_pointonsurface(g.geom))) as epsg from g)
  select json_build_object(
    'areaFeddan', round((extensions.st_area(z.geom::extensions.geography) / 4200.83)::numeric, 2),
    -- More than a strip along the edge: two hand-drawn borders never meet exactly.
    'covers', (select coalesce(json_agg(p.name order by p.name), '[]') from public.parcels p
               where p.farm_id = p_farm and p.id is distinct from p_parcel
                 and extensions.st_area(extensions.st_intersection(p.boundary, z.geom)::extensions.geography) > 0.05 * least(extensions.st_area(p.boundary::extensions.geography), extensions.st_area(z.geom::extensions.geography))),
    'farAway', (select extensions.st_distance(extensions.st_union(p.boundary)::extensions.geography, z.geom::extensions.geography) > 20000 from public.parcels p where p.farm_id = p_farm),
    'cancelled', (select count(*)::int from public.report_requests r join public.parcels p on p.id = r.parcel_id
                  where r.parcel_id = p_parcel and r.status in ('waiting', 'rejected') and r.pixel_x is not null
                    and not (p.utm_epsg = z.epsg and extensions.st_area(extensions.st_intersection(extensions.st_transform(z.geom, z.epsg),
                              extensions.st_makeenvelope(r.pixel_x - 5, r.pixel_y - 5, r.pixel_x + 5, r.pixel_y + 5, z.epsg))) > 1)))
  from z;
$$;

-- A request keeps its square, also when the border no longer holds it.
alter table public.report_requests drop constraint report_requests_square_fkey;
drop view public.report_request_list;
create view public.report_request_list with (security_invoker = 'true') as
  select r.id, r.parcel_id, pa.name as parcel_name, pa.name_en as parcel_name_en, pa.farm_id, f.name as farm_name, f.name_en as farm_name_en,
         r.inspector_id, private.name_of(r.inspector_id) as inspector_name, private.name_en_of(r.inspector_id) as inspector_name_en,
         r.photos_needed, r.status, r.requested_at, r.closed_at, last.id as last_report_id, last.review_note as last_review_note, last.created_at as last_sent_at,
         case when r.pixel_x is not null then extensions.st_asgeojson(extensions.st_transform(case when extensions.st_area(q.part) > 0 then q.part else q.whole end, 4326), 7)::json end as square,
         r.pixel_x, r.pixel_y
  from public.report_requests r
  join public.parcels pa on pa.id = r.parcel_id
  join public.farms f on f.id = pa.farm_id
  -- A square that the border no longer holds is still drawn: its report was made there.
  cross join lateral (select w.whole, extensions.st_intersection(extensions.st_transform(pa.boundary, pa.utm_epsg), w.whole) as part
                      from (select extensions.st_makeenvelope(r.pixel_x - 5, r.pixel_y - 5, r.pixel_x + 5, r.pixel_y + 5, pa.utm_epsg) as whole) w) q
  left join lateral (select i.id, i.review_note, i.created_at from public.inspections i where i.request_id = r.id order by i.created_at desc limit 1) last on true;
grant select on public.report_request_list to person;

create function private.add_parcel(p_farm uuid, p_name text, p_crop smallint, p_shape json) returns uuid
    language plpgsql
    set search_path to ''
    as $$
declare
  v_id uuid;
begin
  insert into public.parcels (farm_id, name, crop_id, boundary) values (p_farm, p_name, p_crop, private.shape_of(p_shape)::extensions.geometry(MultiPolygon, 4326)) returning id into v_id;
  if private.build_parcel_pixels(array[v_id]) = 0 then raise exception 'too_small'; end if;
  return v_id;
end;
$$;

-- Access, crop, reports and the weekly states stay. The squares inside both borders keep their results.
create function private.change_border(p_parcel uuid, p_shape json, p_who uuid) returns integer
    language plpgsql
    set search_path to ''
    as $$
declare
  v_zone integer;
  v_gone integer;
begin
  select utm_epsg into v_zone from public.parcels where id = p_parcel for update;
  update public.parcels set boundary = private.shape_of(p_shape)::extensions.geometry(MultiPolygon, 4326) where id = p_parcel;
  if (select count(*) from private.parcel_grid(array[p_parcel])) = 0 then raise exception 'too_small'; end if;
  if (select utm_epsg from public.parcels where id = p_parcel) <> v_zone then
    delete from public.parcel_pixels where parcel_id = p_parcel; -- other coordinates: no square is the same
    update public.report_requests set status = case when status in ('waiting', 'rejected') then 'cancelled' else status end, pixel_x = null, pixel_y = null where parcel_id = p_parcel and pixel_x is not null;
  else
    delete from public.parcel_pixels x where x.parcel_id = p_parcel
      and not exists (select 1 from private.parcel_grid(array[p_parcel]) g where g.pixel_x = x.pixel_x and g.pixel_y = x.pixel_y);
    update public.parcel_pixels x set inside_share = g.inside_share from private.parcel_grid(array[p_parcel]) g
    where x.parcel_id = p_parcel and g.pixel_x = x.pixel_x and g.pixel_y = x.pixel_y;
  end if;
  perform private.build_parcel_pixels(array[p_parcel]);
  update public.report_requests r set status = 'cancelled', closed_at = now(), closed_by = p_who
  where r.parcel_id = p_parcel and r.status in ('waiting', 'rejected') and r.pixel_x is not null
    and not exists (select 1 from public.parcel_pixels x where x.parcel_id = p_parcel and x.pixel_x = r.pixel_x and x.pixel_y = r.pixel_y);
  get diagnostics v_gone = row_count;
  perform private.work_out_again(p_parcel); -- from the squares that are known; the others follow with the pictures
  return v_gone;
end;
$$;

create function private.read_again(p_farm uuid) returns void
    language sql
    set search_path to ''
    as $$
  insert into public.sat_jobs as j (farm_id, again) values (p_farm, true)
  on conflict (farm_id) do update set state = 'waiting', again = true, tries = 0, busy_until = null, asked_at = now();
$$;

-- 4. The details of old weeks go, their states stay. Not where a report was made that week, and not on a
--    parcel with an open request.
create function private.tidy_squares(p_today date default current_date) returns integer
    language plpgsql
    set search_path to ''
    as $$
declare
  v_count integer;
begin
  delete from public.pixel_results x using public.weekly_runs r
  where r.id = x.run_id and r.week_start < p_today - 26 * 7
    and not exists (select 1 from public.inspections i where i.parcel_id = x.parcel_id and i.photo_date >= r.week_start and i.photo_date < r.week_start + 7)
    and not exists (select 1 from public.report_requests q where q.parcel_id = x.parcel_id and q.status in ('waiting', 'pending', 'rejected'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.shape_of(json), private.border_check(uuid, uuid, json), private.add_parcel(uuid, text, smallint, json), private.change_border(uuid, json, uuid), private.read_again(uuid), private.tidy_squares(date) from public;

