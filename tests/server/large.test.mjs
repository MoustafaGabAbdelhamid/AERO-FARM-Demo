// Many farms and two years of results: nothing is cut off, and the first page stays fast.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { sql } from "../lib/copy-ours.mjs";
import { who } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

const PARCELS = 500;
const WEEKS = 104;
let id;

before(() => {
  id = sql(`select gen_random_uuid()`).trim();
  sql(`
    insert into public.farms (id, name, governorate_id) values ('${id}', 'مزرعة كبيرة', 1);
    -- ${PARCELS} parcels of 60 x 60 m, side by side, and one of 400 x 400 m
    insert into public.parcels (farm_id, name, crop_id, boundary)
      select '${id}', 'أرض ' || n, 1, extensions.st_multi(extensions.st_makeenvelope(29.2 + (n % 25) * 0.0007, 23.0 + (n / 25) * 0.0007, 29.2 + (n % 25) * 0.0007 + 0.0006, 23.0 + (n / 25) * 0.0007 + 0.0006, 4326)) from generate_series(1, ${PARCELS - 1}) n;
    insert into public.parcels (farm_id, name, crop_id, boundary) values ('${id}', 'أرض واسعة', 1, extensions.st_multi(extensions.st_makeenvelope(29.3, 23.0, 29.3039, 23.0036, 4326)));
    insert into public.weekly_runs (farm_id, week_start, picture_date, source, is_published)
      select '${id}', date '2026-12-21' - 7 * n, date '2026-12-23' - 7 * n, 'ndvi_rule', true from generate_series(0, ${WEEKS - 1}) n;
    insert into public.parcel_status (run_id, parcel_id, horizon, status, score, pixel_count, no_data_share)
      select r.id, p.id, h, case when hashtext(p.id::text || h) % 2 = 0 then 'healthy' else 'not_healthy' end::public.health_state, 50, 36, 0
      from public.weekly_runs r, public.parcels p, unnest(enum_range(null::public.horizon)) h where r.farm_id = '${id}' and p.farm_id = '${id}';
    insert into public.assignments (profile_id, farm_id, parcel_id) values ('${who["moderator.one"]}', '${id}', null);
    insert into public.assignments (profile_id, farm_id, parcel_id) select '${who["owner.new"]}', '${id}', id from public.parcels where farm_id = '${id}';
    analyze;`);
});
after(() => sql(`delete from public.parcel_status s using public.parcels p where p.id = s.parcel_id and p.farm_id = '${id}'; delete from public.farms where id = '${id}'; delete from public.weekly_runs where farm_id = '${id}'`));

for (const username of ["moderator.one", "owner.new"])
  test(`${username} gets all ${PARCELS} parcels with the right states, fast`, async () => {
    const me = await login(username);
    await me.farms(); // the first question opens the connection
    const from = performance.now();
    const all = await me.states();
    const ms = Math.round(performance.now() - from);
    const mine = new Set((await me.parcels()).filter((p) => p.farm === id).map((p) => p.id));
    const states = all.filter((s) => mine.has(s.parcel));
    assert.equal(mine.size, PARCELS);
    assert.equal(states.length, PARCELS * (username === "owner.new" ? 1 : 3)); // owners get no forecasts
    const [row] = JSON.parse(sql(`select json_agg(x) from (select parcel_id, status from public.parcel_status s join public.weekly_runs r on r.id = s.run_id where r.farm_id = '${id}' and horizon = 'now' and r.week_start = '2026-12-21' limit 1) x`));
    assert.equal(states.find((s) => s.parcel === row.parcel_id && s.when === "now").state, row.status);
    console.log(`# ${username}: ${ms} ms`);
    assert.ok(ms < 500, `${ms} ms`);
  });

test(`admin.one gets all ${PARCELS} parcels fast, and no states`, async () => {
  const me = await login("admin.one");
  await me.farms();
  const from = performance.now();
  const parcels = await me.parcels();
  const ms = Math.round(performance.now() - from);
  assert.equal(parcels.filter((p) => p.farm === id).length, PARCELS);
  assert.deepEqual((await me.states()).filter((s) => s.parcel === parcels.find((p) => p.farm === id).id), []);
  console.log(`# admin.one: ${ms} ms`);
  assert.ok(ms < 500, `${ms} ms`);
});

test("the history has every week, and a large parcel every square", async () => {
  const me = await login("moderator.one");
  const wide = (await me.parcels()).find((p) => p.name === "أرض واسعة").id;
  assert.equal((await me.history(wide)).length, WEEKS);
  sql(`set search_path = extensions, public; select private.build_parcel_pixels(array['${wide}']::uuid[]);
       insert into public.pixel_results (run_id, parcel_id, pixel_x, pixel_y, now, week_1, week_2)
       select r.id, x.parcel_id, x.pixel_x, x.pixel_y, 'healthy', 'healthy', 'healthy' from public.parcel_pixels x, public.weekly_runs r where x.parcel_id = '${wide}' and r.farm_id = '${id}' and r.week_start = '2026-12-21'`);
  const from = performance.now();
  const squares = await me.squares(wide);
  console.log(`# ${squares.length} squares: ${Math.round(performance.now() - from)} ms`);
  assert.ok(squares.length > 1500);
  assert.equal(squares.length, Number(sql(`select count(*) from public.parcel_pixels where parcel_id = '${wide}'`)));
});
