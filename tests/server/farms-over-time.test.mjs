// A farm changes: another border, one parcel more, the final model, and years of weekly pictures.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { sql } from "../lib/copy-ours.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { login } from "../lib/server.mjs";

const API = "http://127.0.0.1:8790/v1"; // the test copy on this computer

const PHOTO = readFileSync(new URL("../files/wheat.jpg", import.meta.url));
/** The parcel's own border, cut off: only the part up to this share of its width. */
const cut = (id, share) => JSON.parse(sql(`with b as (select extensions.st_envelope(boundary) e from public.parcels where id = '${id}')
  select extensions.st_asgeojson(extensions.st_makeenvelope(extensions.st_xmin(e), extensions.st_ymin(e), extensions.st_xmin(e) + (extensions.st_xmax(e) - extensions.st_xmin(e)) * ${share}, extensions.st_ymax(e), 4326)) from b`));
const inputs = (farm, day) =>
  sql(`insert into private.model_inputs (run_id, parcel_id, pixel_x, pixel_y, pixel_coverage_pct, is_pure_s2, is_clear, ndvi, msavi, ndre, ndmi, si_proxy)
       select r.id, x.parcel_id, x.pixel_x, x.pixel_y, 100, true, true, 0.75, 0.7, 0.45, 0.35, 0.05 from public.weekly_runs r, public.parcel_pixels x join public.parcels p on p.id = x.parcel_id
       where r.farm_id = '${farm.id}' and p.farm_id = '${farm.id}' and r.picture_date = '${day}'`);

test("a new border keeps access, crop, reports and earlier weeks; requests outside it are cancelled", async () => {
  const farm = await farmOfItsOwn({ parcels: 2 });
  const { admin } = farm;
  const [mine, neighbour] = farm.parcels;
  farm.picture(daysAgo(9), "not_healthy");
  farm.picture(daysAgo(2), "healthy");
  inputs(farm, daysAgo(2));
  const inspector = await farm.person("inspector", null);
  const moderator = await farm.person("moderator", null);
  const squares = (await moderator.squares(mine)).sort((a, b) => a.x - b.x);
  const beside = (await moderator.squares(neighbour)).length;
  const [west, east] = [squares[0], squares.at(-1)];
  await farm.visit(inspector.id, mine, [west, east]);
  const inside = (await inspector.requests()).find((r) => Math.abs(r.x - west.x) < 1);
  await inspector.sendReport({ request: inside.id, at: inside.middle, crop: null, photos: [await inspector.uploadPhoto(inside.id, PHOTO)] });

  const geometry = cut(mine, 0.5);
  const check = await admin.send("POST", `/admin/farms/${farm.id}/border-check`, { parcel: mine, geometry });
  assert.deepEqual([check.cancelled, check.covers, check.farAway], [1, [], false]);
  assert.deepEqual(await admin.send("PUT", `/admin/parcels/${mine}/border`, { geometry }), { cancelled: 1 });

  const states = Object.fromEntries((await inspector.requests()).map((r) => [r.x === east.x ? "east" : "west", r.state]));
  assert.deepEqual(states, { east: "cancelled", west: "pending" });
  const after = await moderator.squares(mine);
  assert.ok(after.length < squares.length * 0.7 && after.every((s) => s.state === "healthy"), "the squares that stayed keep their result");
  assert.equal((await moderator.history(mine)).length, 2);
  assert.equal((await farm.owners[0].parcels()).length, 1);
  assert.equal((await admin.reports()).filter((r) => r.parcel === mine).length, 1);
  assert.equal((await moderator.squares(neighbour)).length, beside, "the neighbour is as it was");
  assert.equal(sql(`select again::text || state from public.sat_jobs where farm_id = '${farm.id}'`).trim(), "truewaiting");
  await assert.rejects(admin.send("PUT", `/admin/parcels/${mine}/border`, { geometry: cut(mine, 0.02) }), /too_small/);
  assert.equal((await moderator.squares(mine)).length, after.length, "a refused border changes nothing");
});

test("a parcel can be added alone; it is told when it lies over another one or far away", async () => {
  const farm = await farmOfItsOwn();
  const { admin } = farm;
  const over = await admin.send("POST", `/admin/farms/${farm.id}/border-check`, { geometry: cut(farm.parcels[0], 0.5) });
  assert.deepEqual([over.covers.length, over.cancelled], [1, 0]);
  const at = (x, y) => ({ type: "Polygon", coordinates: [[[x, y], [x + 0.001, y], [x + 0.001, y + 0.001], [x, y + 0.001], [x, y]]] });
  assert.equal((await admin.send("POST", `/admin/farms/${farm.id}/border-check`, { geometry: at(31.2, 30.1) })).farAway, true);
  const { id } = await admin.send("POST", `/admin/farms/${farm.id}/parcels`, { name: "أرض ٩", crop: null, geometry: at(28.9, 22.05) });
  assert.ok((await admin.parcels()).some((p) => p.id === id && p.farm === farm.id));
  assert.ok(Number(sql(`select count(*) from public.parcel_pixels where parcel_id = '${id}'`)) > 80);
  await assert.rejects(admin.send("POST", `/admin/farms/${farm.id}/parcels`, { name: "أرض ٩", crop: null, geometry: at(28.95, 22.05) }), /exists/);
});

test("the final model's results stop the trial model for that farm only, and keep the alerts and the picture's values", async () => {
  const [farm, other] = [await farmOfItsOwn(), await farmOfItsOwn()];
  const [owner] = farm.owners;
  farm.picture(daysAgo(2), "not_healthy");
  other.picture(daysAgo(2), "healthy");
  inputs(farm, daysAgo(2));
  await owner.setAlertDone((await owner.alerts())[0].id, true);
  const moderator = await farm.person("moderator", null);
  const all = await moderator.squares(farm.parcels[0]);
  const [square] = all;
  const parcels = [{ name: "أرض 1", state: "not_healthy", cause: "water", state_1: "not_healthy", cause_1: "water", state_2: "healthy", cause_2: null, score: 35, veg: 40, chl: 40, wat: 20, sal: 80 }];
  assert.ok(square);
  const squares = all.map((s) => ["أرض 1", s.at[1], s.at[0], "not_healthy", "not_healthy", "healthy", "water", "water", null, 35, 40, 40, 20, 80]);
  sql(`select private.load_model_run('${farm.id}', '${daysAgo(2)}', 'final-1', '${JSON.stringify(parcels)}', '${JSON.stringify(squares)}')`);
  assert.equal(sql(`select count(*) from private.model_inputs where parcel_id = '${farm.parcels[0]}'`).trim(), String(all.length));
  const alerts = await owner.alerts();
  assert.deepEqual([alerts.length, alerts[0].done], [1, true]);
  sql(`update public.sat_jobs set state = 'done', busy_until = null; update public.sat_jobs set state = 'waiting' where farm_id in ('${farm.id}', '${other.id}')`);
  const claimed = [1, 2].map(() => JSON.parse(sql("select public.sat_claim()")));
  assert.equal(claimed.find((c) => c.farm === farm.id).weeks.length, 0);
  assert.ok(claimed.find((c) => c.farm === other.id).weeks.length > 0);
  sql("update public.sat_jobs set state = 'done', todo = '{}', busy_until = null");
});

test("details of squares older than 26 weeks go; the states stay, and so does a week with a report", async () => {
  const farm = await farmOfItsOwn();
  const old = [daysAgo(7 * 30), daysAgo(7 * 28), daysAgo(2)];
  for (const day of old) farm.picture(day, "healthy");
  const inspector = await farm.person("inspector", null);
  sql(`insert into public.report_requests (parcel_id, inspector_id, photos_needed, status) values ('${farm.parcels[0]}', '${inspector.id}', 1, 'approved')`);
  sql(`alter table public.inspections disable trigger user;
       insert into public.inspections (parcel_id, inspector_id, location, gps_accuracy_m, photo_date) select id, '${inspector.id}', centroid, 5, '${old[1]}' from public.parcels where id = '${farm.parcels[0]}';
       alter table public.inspections enable trigger user`);
  sql("select private.tidy_squares()");
  const left = sql(`select r.picture_date from public.weekly_runs r where r.farm_id = '${farm.id}' and exists (select 1 from public.pixel_results x where x.run_id = r.id) order by 1`).trim().split(/\s+/);
  assert.deepEqual(left, [old[1], old[2]]);
  assert.equal((await (await farm.person("moderator", null)).history(farm.parcels[0])).length, 3);
});

test("it is told when a parcel got worse than on the clear picture before; clouds don't count", async () => {
  const farm = await farmOfItsOwn();
  const moderator = await farm.person("moderator", null);
  const worse = async () => (await moderator.send("GET", "/parcels")).parcels[0].states.find((s) => s.when === "now").worse;
  farm.picture(daysAgo(23), "healthy");
  assert.equal(await worse(), false);
  farm.picture(daysAgo(16), "not_healthy");
  assert.equal(await worse(), true);
  farm.picture(daysAgo(9), "no_data");
  assert.equal(await worse(), true);
  farm.picture(daysAgo(2), "healthy");
  assert.equal(await worse(), false);
});

test("a sensor box can't send without end", async () => {
  const farm = await farmOfItsOwn();
  const box = await farm.admin.send("POST", "/admin/sensors", { parcel: farm.parcels[0], name: "Box" });
  const send = () => fetch(`${API}/readings`, { method: "POST", headers: { "content-type": "application/json", "x-device-key": box.key }, body: JSON.stringify({ readings: Array.from({ length: 100 }, () => ({ soil_moisture_pct: 30 })) }) });
  const answers = [];
  for (let i = 0; i < 7; i++) answers.push((await send()).status);
  assert.deepEqual(answers, [200, 200, 200, 200, 200, 200, 429]);
});

test("all 27 governorates can be chosen", async () => {
  assert.equal((await (await login("admin.one")).governorates()).length, 27);
});
