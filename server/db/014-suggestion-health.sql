-- The admin doesn't see crop health (ADR 0006). The one exception: the parcel of a suggestion that waits for
-- an answer, its current state and squares, without score or forecast.
create function public.suggestion_health(p_suggestion uuid) returns json
    language plpgsql stable security definer
    set search_path to ''
    as $$
begin
  if not (select private.is_admin()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return (
    select json_build_object(
      'state', st.status, 'cause', st.main_cause, 'level', private.level_of(st.status, st.score),
      'picture', coalesce(c.picture_date, c.week_start), 'clouds', c.clouds,
      'squares', (select coalesce(json_agg(json_build_object('x', r.pixel_x, 'y', r.pixel_y, 'lat', sh.centre_lat, 'lng', sh.centre_lng,
                    'square', sh.square, 'now', r.now, 'level', private.level_of(r.now, r.score), 'cause', r.cause)), '[]'::json)
                  from public.pixel_results r
                  join private.square_shapes(s.parcel_id, c.run_id) sh on sh.pixel_x = r.pixel_x and sh.pixel_y = r.pixel_y
                  where r.run_id = c.run_id and r.parcel_id = s.parcel_id))
    from public.suggestions s
    join private.current_weeks c on c.parcel_id = s.parcel_id
    join public.parcel_status st on st.parcel_id = c.parcel_id and st.run_id = c.run_id and st.horizon = 'now'
    where s.id = p_suggestion and s.state = 'waiting');
end;
$$;
revoke all on function public.suggestion_health(uuid) from public;
grant execute on function public.suggestion_health(uuid) to person;
