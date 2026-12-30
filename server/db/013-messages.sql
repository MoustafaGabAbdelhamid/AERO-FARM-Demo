-- Push messages, in the person's own language: one when an owner's parcel gets into trouble, one when an
-- inspector is asked for reports or must redo one. Never to somebody who is switched off.
create function private.push(p_person uuid, p_title_ar text, p_title_en text, p_body_ar text, p_body_en text, p_data jsonb) returns void
    language sql
    set search_path to ''
    as $$
  insert into private.push_queue (messages)
  select jsonb_agg(jsonb_build_object('to', t.token, 'sound', 'default', 'channelId', 'alerts',
           'title', case when pr.language = 'en' then p_title_en else p_title_ar end,
           'body', case when pr.language = 'en' then p_body_en else p_body_ar end, 'data', p_data))
  from public.profiles pr join public.push_tokens t on t.profile_id = pr.id
  where pr.id = p_person and pr.is_active
  having count(*) > 0
$$;

create or replace function private.alerts_push() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  n record;
begin
  for n in select a.id, a.owner_id, a.main_cause, pa.name, coalesce(pa.name_en, pa.name) as name_en from new_rows a join public.parcels pa on pa.id = a.parcel_id loop
    perform private.push(n.owner_id, n.name || ' غير سليمة', n.name_en || ' is not healthy',
      case n.main_cause when 'water' then 'نقص المياه. ' when 'vegetation' then 'النبات ضعيف. ' when 'chlorophyll' then 'أوراق شاحبة. ' when 'salinity' then 'ملوحة في التربة. ' else '' end || 'اضغط لترى المكان.',
      case n.main_cause when 'water' then 'Low water. ' when 'vegetation' then 'Weak plants. ' when 'chlorophyll' then 'Pale leaves. ' when 'salinity' then 'Salt in the soil. ' else '' end || 'Tap to see where.',
      jsonb_build_object('screen', 'alerts', 'alertId', n.id));
  end loop;
  return null;
end;
$$;

create function private.requests_push() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  n record;
begin
  -- Several squares asked at once are one message.
  for n in
    select r.inspector_id, count(*) as many, (array_agg(r.id))[1] as id, min(pa.name) as name, min(coalesce(pa.name_en, pa.name)) as name_en, min(f.name) as farm, min(coalesce(f.name_en, f.name)) as farm_en, min(r.photos_needed) as photos
    from new_rows r join public.parcels pa on pa.id = r.parcel_id join public.farms f on f.id = pa.farm_id where r.status = 'waiting' group by r.inspector_id
  loop
    if n.many = 1 then
      perform private.push(n.inspector_id, 'تقرير جديد: ' || n.name, 'New report: ' || n.name_en, n.farm || '، عدد الصور ' || n.photos, n.farm_en || ', photos: ' || n.photos, jsonb_build_object('screen', 'request', 'id', n.id));
    else
      perform private.push(n.inspector_id, 'تقارير جديدة: ' || n.many, 'New reports: ' || n.many, n.farm, n.farm_en, jsonb_build_object('screen', 'requests'));
    end if;
  end loop;
  return null;
end;
$$;
create trigger requests_push after insert on public.report_requests referencing new table as new_rows for each statement execute function private.requests_push();

create function private.request_redo_push() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  n record;
begin
  select pa.name, coalesce(pa.name_en, pa.name) as name_en, (select i.review_note from public.inspections i where i.request_id = new.id order by i.created_at desc limit 1) as why into n
  from public.parcels pa where pa.id = new.parcel_id;
  perform private.push(new.inspector_id, 'أعد التقرير: ' || n.name, 'Redo the report: ' || n.name_en, coalesce(n.why, 'اضغط لتفتح الطلب.'), coalesce(n.why, 'Tap to open the request.'), jsonb_build_object('screen', 'request', 'id', new.id));
  return null;
end;
$$;
create trigger request_redo_push after update of status on public.report_requests for each row when (new.status = 'rejected' and old.status <> 'rejected') execute function private.request_redo_push();
revoke all on function private.push(uuid, text, text, text, text, jsonb), private.requests_push(), private.request_redo_push() from public;
