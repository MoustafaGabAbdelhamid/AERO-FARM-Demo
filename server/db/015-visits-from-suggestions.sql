-- A visit starts only from a moderator's suggestion (ADR 0006): requests are made by accepting one that
-- waits, never from a free list of squares.
create function public.admin_accept_suggestion(p_suggestion uuid, p_inspector uuid, p_photos integer, p_answer text) returns integer
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  s public.suggestions;
  v_count integer;
begin
  if not (select private.is_admin()) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into s from public.suggestions where id = p_suggestion and state = 'waiting' for update; -- one admin at a time
  if not found then return null; end if; -- answered already
  if not exists (select 1 from public.profiles where id = p_inspector and role = 'inspector' and is_active) then raise exception 'not_an_inspector'; end if;
  if coalesce(p_photos, 0) not between 1 and 10 then raise exception 'bad_photo_count'; end if;
  if not private.person_can_see_parcel(p_inspector, s.parcel_id) then raise exception 'no_access'; end if;
  -- A new border may have moved a square away since the moderator marked it.
  if exists (select 1 from jsonb_array_elements(s.squares) e
             where not exists (select 1 from public.parcel_pixels x where x.parcel_id = s.parcel_id and x.pixel_x = (e ->> 'x')::integer and x.pixel_y = (e ->> 'y')::integer))
    then raise exception 'no_square'; end if;
  insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by, pixel_x, pixel_y)
  select distinct s.parcel_id, p_inspector, p_photos, (select private.person()), (e ->> 'x')::integer, (e ->> 'y')::integer
  from jsonb_array_elements(s.squares) e
  on conflict (parcel_id, inspector_id, pixel_x, pixel_y) where status in ('waiting', 'pending', 'rejected') do nothing;
  get diagnostics v_count = row_count;
  update public.suggestions set state = 'accepted', answer = p_answer, answered_by = (select private.person()), answered_at = now() where id = p_suggestion;
  return v_count;
end;
$$;
revoke all on function public.admin_accept_suggestion(uuid, uuid, integer, text) from public;
grant execute on function public.admin_accept_suggestion(uuid, uuid, integer, text) to person;
-- public.admin_request_reports stays, unused: the backend of the version before still calls it after a
-- `release -- back`, and the database only grows.
