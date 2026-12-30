// Nothing that people made is deleted; a corrected crop counts at once; everybody chooses their own password.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { sql } from "../lib/copy-ours.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { parcel, who } from "../lib/names.mjs";
import { newRequest } from "../lib/requests.mjs";
import { login, Refused } from "../lib/server.mjs";

const PHOTO = readFileSync(new URL("../files/wheat.jpg", import.meta.url));
const last = async (admin, what) => (await admin.send("GET", "/admin/activity")).activity.find((a) => a.what === what);

test("there is no way to delete a farm, parcel, person, request, report or sensor box", async () => {
  const admin = await login("admin.one");
  const report = (await admin.reports())[0];
  for (const path of [`/admin/farms/${(await admin.farms())[0].id}`, `/admin/parcels/${parcel.canal}`, `/admin/people/${who["owner.new"]}`, `/admin/requests/${report.request}`, `/admin/reports/${report.id}`, `/admin/sensors/${(await admin.sensorBoxes())[0].id}`])
    await assert.rejects(admin.send("DELETE", path, {}), /not_found/, path);
});

test("an archived farm keeps everything, cancels its open requests, and comes back; a taken name needs a new one", async () => {
  const farm = await farmOfItsOwn();
  const { admin } = farm;
  farm.picture(daysAgo(2), "not_healthy");
  const inspector = await farm.person("inspector", null);
  const [s] = await admin.squares(farm.parcels[0]);
  await admin.askForReports(inspector.id, [{ parcel: farm.parcels[0], x: s.x, y: s.y, photos: 1 }]);
  assert.deepEqual(await admin.send("GET", `/admin/farms/${farm.id}/archive`), { people: 2, reports: 0, openRequests: 1, archivedAt: null, nameTaken: false });
  await admin.send("POST", `/admin/farms/${farm.id}/archive`, {});
  assert.equal((await admin.requests()).find((r) => r.inspector === inspector.id).state, "cancelled");
  assert.deepEqual([await farm.owners[0].parcels(), await farm.owners[0].alerts(), await inspector.farms()], [[], [], []]);
  await assert.rejects(admin.askForReports(inspector.id, [{ parcel: farm.parcels[0], x: s.x, y: s.y, photos: 1 }]), /no_access/);

  // Its name is free for another farm. Then the old one needs a new name.
  const twin = sql(`insert into public.farms (governorate_id, name) select governorate_id, name from public.farms where id = '${farm.id}' returning id`).trim();
  assert.equal((await admin.send("GET", `/admin/farms/${farm.id}/archive`)).nameTaken, true);
  await assert.rejects(admin.send("POST", `/admin/farms/${farm.id}/restore`, {}), /exists/);
  await admin.send("POST", `/admin/farms/${farm.id}/restore`, { name: `${farm.name} ٢` });
  assert.equal((await farm.owners[0].parcels()).length, 1);
  assert.equal((await farm.owners[0].alerts()).length, 1);
  assert.equal((await last(admin, "farm_restored")).whoId, admin.id);
  sql(`delete from public.farms where id = '${twin}'`);
});

test("a cancelled request stays, and the inspector sees that the admin cancelled it", async () => {
  const request = await newRequest("palm", 1);
  const admin = await login("admin.one");
  const me = await login("inspector.one");
  await admin.send("PATCH", `/admin/requests/${request.id}`, { photos: 4 });
  assert.equal((await me.requests()).find((r) => r.id === request.id).photos, 4);
  await admin.cancelRequest(request.id);
  assert.equal((await me.requests()).find((r) => r.id === request.id).state, "cancelled");
  await assert.rejects(admin.send("PATCH", `/admin/requests/${request.id}`, { photos: 2 }), /cannot_change/);
  await assert.rejects(admin.cancelRequest(request.id), /cannot_cancel/);
  // A report made before the cancelling may still arrive later; one made after it is refused.
  await assert.rejects(me.sendReport({ request: request.id, at: request.middle, crop: null, photos: await Promise.all([1, 2, 3, 4].map(() => me.uploadPhoto(request.id, PHOTO))) }), /cancelled/);
});

test("taking an inspector's access away asks what happens to the open requests", async () => {
  const farm = await farmOfItsOwn();
  const { admin } = farm;
  farm.picture(daysAgo(2), "healthy");
  const [first, second] = [await farm.person("inspector", null), await farm.person("inspector", null)];
  const squares = await admin.squares(farm.parcels[0]);
  await admin.askForReports(first.id, squares.slice(0, 2).map((s) => ({ parcel: farm.parcels[0], x: s.x, y: s.y, photos: 2 })));
  const access = (await admin.access()).find((a) => a.person === first.id).id;
  const asked = await admin.send("GET", `/admin/access/${access}/requests`);
  assert.equal(asked.open, 2);
  assert.ok(asked.others.some((o) => o.id === second.id) && !asked.others.some((o) => o.id === who["inspector.two"]));
  await assert.rejects(admin.takeAway(access), /open_requests/);
  await assert.rejects(admin.takeAway(access, who["inspector.two"]), /no_access/);
  await admin.takeAway(access, second.id);
  assert.deepEqual([...new Set((await second.requests()).map((r) => r.state))], ["waiting"]);
  assert.equal((await second.requests()).length, 2);
  assert.deepEqual(await first.parcels(), []);
});

test("a corrected crop changes the newest result at once, and only that parcel's", async () => {
  // Real saved picture values are needed: made here by hand for a farm of its own.
  const farm = await farmOfItsOwn({ parcels: 2 });
  const { admin } = farm;
  const [mine, neighbour] = farm.parcels;
  farm.picture(daysAgo(9), "healthy");
  farm.picture(daysAgo(2), "healthy");
  sql(`insert into private.model_inputs (run_id, parcel_id, pixel_x, pixel_y, pixel_coverage_pct, is_pure_s2, is_clear, ndvi, msavi, ndre, ndmi, si_proxy)
       select r.id, x.parcel_id, x.pixel_x, x.pixel_y, 100, true, true, 0.75, 0.7, 0.45, 0.35, 0.05 from public.weekly_runs r, public.parcel_pixels x
       where r.farm_id = '${farm.id}' and r.picture_date = '${daysAgo(2)}' and x.parcel_id in ('${mine}', '${neighbour}')`);
  const state = async (p) => (await admin.states()).find((s) => s.parcel === p && s.when === "now");
  const before = await state(neighbour);
  assert.deepEqual(await admin.changeCrop(mine, null), { result: "now" });
  assert.equal((await state(mine)).state, "transition");
  assert.ok((await admin.squares(mine)).every((s) => s.state === "transition"));
  assert.deepEqual(await state(neighbour), before);
  const wheat = (await admin.crops()).find((c) => c.name === "Wheat").id;
  assert.deepEqual(await admin.changeCrop(mine, wheat), { result: "now" });
  assert.equal((await state(mine)).state, "healthy");
  assert.equal((await admin.history(mine)).length, 2);
  // Without the saved values it counts from the next picture.
  sql(`delete from private.model_inputs where parcel_id = '${mine}'`);
  assert.deepEqual(await admin.changeCrop(mine, null), { result: "next" });
});

test("the crop of an approved report can become the parcel's, and be undone while it is the latest change", async () => {
  const farm = await farmOfItsOwn();
  const { admin } = farm;
  farm.picture(daysAgo(2), "healthy");
  const inspector = await farm.person("inspector", null);
  const [s] = await admin.squares(farm.parcels[0]);
  await admin.askForReports(inspector.id, [{ parcel: farm.parcels[0], x: s.x, y: s.y, photos: 1 }]);
  const [request] = await inspector.requests();
  const crop = Object.fromEntries((await admin.crops()).map((c) => [c.name, c.id]));
  await inspector.sendReport({ request: request.id, at: request.middle, crop: crop.Onion, secondCrop: crop.Clover, photos: [await inspector.uploadPhoto(request.id, PHOTO)] });
  const report = (await admin.reports()).find((r) => r.request === request.id);
  const recorded = async () => (await admin.parcels()).find((p) => p.id === farm.parcels[0]).crop;
  await assert.rejects(admin.send("POST", `/admin/reports/${report.id}/crop`, { crop: crop.Onion }), Refused); // not approved yet
  await admin.review(report.id, true);
  assert.equal(await recorded(), "Wheat"); // approving changes nothing
  await assert.rejects(admin.send("POST", `/admin/reports/${report.id}/crop`, { crop: crop.Maize }), /not_in_report/);
  await admin.send("POST", `/admin/reports/${report.id}/crop`, { crop: crop.Clover });
  assert.equal(await recorded(), "Clover");
  const { change } = await admin.send("GET", `/admin/reports/${report.id}/crop`);
  assert.deepEqual([change.from, change.to, change.canUndo], [crop.Wheat, crop.Clover, true]);
  await admin.changeCrop(farm.parcels[0], crop.Maize);
  await assert.rejects(admin.send("POST", `/admin/crop-changes/${change.id}/undo`, {}), /not_the_latest/);
  sql(`update public.crop_changes set undone_at = now() where parcel_id = '${farm.parcels[0]}' and to_crop = ${crop.Maize}; update public.parcels set crop_id = ${crop.Clover} where id = '${farm.parcels[0]}'`);
  await admin.send("POST", `/admin/crop-changes/${change.id}/undo`, {});
  assert.equal(await recorded(), "Wheat");
});

test("a new person must choose a password before they see anything; everybody can change theirs", async () => {
  const farm = await farmOfItsOwn();
  const username = `t.${crypto.randomUUID().slice(0, 8)}`;
  const made = await farm.admin.addPerson({ fullName: "Someone new", role: "farm_owner", username });
  await farm.admin.give(made.profileId, farm.id, farm.parcels[0]);
  const me = await login(username, made.password);
  assert.equal((await me.me()).mustChoosePassword, true);
  assert.deepEqual(await me.parcels(), []);
  await assert.rejects(me.choosePassword("short"), /too_short/);
  const elsewhere = await login(username, made.password);
  await me.choosePassword("my own password");
  assert.equal((await me.parcels()).length, 1);
  await assert.rejects(elsewhere.me(), Refused); // other phones are logged out
  await assert.rejects(login(username, made.password), Refused);
  await assert.rejects(me.choosePassword("another password", "wrong one"), /wrong_password/);
  await me.choosePassword("another password", "my own password");
  await login(username, "another password");
  assert.equal((await (await login("owner.one")).me()).mustChoosePassword, false); // moved people aren't asked
});

test("a person changes their own phone number and language, but nothing else", async () => {
  const me = await login("owner.two");
  await me.change({ phone: "010 5550 0199", language: "ar", role: "admin", fullName: "x", username: "x" });
  const now = await me.me();
  assert.deepEqual([now.phone, now.language, now.role, now.username], ["010 5550 0199", "ar", "farm_owner", "owner.two"]);
  await assert.rejects(me.change({ phone: "call me" }), /bad_phone/);
  await me.change({ phone: null, language: "en" });
});

test("an inspector gets the owners' numbers only while the own request is open", async () => {
  const request = (await (await login("inspector.one")).requests()).find((r) => r.parcel === parcel.canal && r.state === "waiting");
  const me = await login("inspector.one");
  const { owners } = await me.send("GET", `/requests/${request.id}/owners`);
  // (Other tests give this parcel to more people.)
  assert.deepEqual(owners.filter((o) => /^Farm Owner/.test(o.nameEn)).map((o) => [o.nameEn, o.phone]), [["Farm Owner 1", "01055500101"], ["Farm Owner 2", null]]);
  assert.deepEqual((await (await login("inspector.two")).send("GET", `/requests/${request.id}/owners`)).owners, []);
  const done = (await me.requests()).find((r) => r.state === "approved");
  assert.deepEqual((await me.send("GET", `/requests/${done.id}/owners`)).owners, []);
});

test("a moderator suggests squares on an own parcel; the admin accepts or declines with a reason", async () => {
  const moderator = await login("moderator.one");
  const admin = await login("admin.one");
  const [a, b] = await moderator.squares(parcel.canal);
  const suggest = (me, p, squares, reason = "Dry since last week") => me.send("POST", "/suggestions", { parcel: p, squares: squares.map(({ x, y }) => ({ x, y })), reason });
  const first = await suggest(moderator, parcel.canal, [a, b]);
  const second = await suggest(moderator, parcel.canal, [a]);
  await assert.rejects(suggest(await login("moderator.two"), parcel.house, [a]));
  for (const person of ["owner.one", "inspector.one"]) await assert.rejects(suggest(await login(person), parcel.canal, [a]), Refused, person);
  assert.deepEqual((await (await login("owner.one")).send("GET", "/suggestions")).suggestions, []);
  assert.deepEqual((await (await login("moderator.two")).send("GET", "/suggestions")).suggestions, []);
  await assert.rejects(admin.send("POST", `/admin/suggestions/${second.id}`, { accept: false }), /reason_needed/);
  await admin.send("POST", `/admin/suggestions/${second.id}`, { accept: false, answer: "Visited yesterday" });
  assert.deepEqual(await admin.send("POST", `/admin/suggestions/${first.id}`, { accept: true, inspector: who["inspector.one"], photos: 2 }), { made: 2 });
  await assert.rejects(admin.send("POST", `/admin/suggestions/${first.id}`, { accept: true, inspector: who["inspector.one"], photos: 2 }), /already_answered/);
  const mine = (await moderator.send("GET", "/suggestions")).suggestions;
  assert.deepEqual([mine.find((s) => s.id === first.id).state, mine.find((s) => s.id === second.id).answer], ["accepted", "Visited yesterday"]);
  sql("update public.report_requests set status = 'cancelled' where requested_at > now() - interval '1 minute' and status = 'waiting' and photos_needed = 2 and pixel_x in (" + [a.x, b.x].join(",") + ")");
});

test("a moderator sees whether each owner acted", async () => {
  const { owners } = await (await login("moderator.one")).send("GET", `/parcels/${parcel.canal}/owners`);
  const known = owners.filter((o) => /^Farm Owner/.test(o.nameEn));
  assert.equal(known.length, 2);
  assert.ok(known.every((o) => o.since && !o.doneAt && !("phone" in o)));
  assert.deepEqual((await (await login("owner.one")).send("GET", `/parcels/${parcel.canal}/owners`)).owners, []);
});

test("the activity list says who did what, without passwords, and only the admin reads it", async () => {
  const admin = await login("admin.one");
  const { activity } = await admin.send("GET", "/admin/activity");
  assert.ok(new Set(activity.map((a) => a.what)).size > 8);
  assert.doesNotMatch(JSON.stringify(activity), /password"\s*:|their-own-choice|dev_[0-9a-f]{10}/);
  await assert.rejects((await login("moderator.one")).send("GET", "/admin/activity"), Refused);
});

test("shapes that can't hold a square are named before anything is saved", async () => {
  const admin = await login("admin.one");
  const box = (name, size) => ({ name, crop_id: null, geometry: { type: "Polygon", coordinates: [[[29.5, 22.2], [29.5 + size, 22.2], [29.5 + size, 22.2 + size], [29.5, 22.2 + size], [29.5, 22.2]]] } });
  const parcels = [box("أرض", 0.001), box("غرفة الطلمبة", 0.00002)];
  const farms = (await admin.farms()).length;
  assert.deepEqual(await admin.send("POST", "/admin/farms/check", { parcels }), { tooSmall: ["غرفة الطلمبة"] });
  await assert.rejects(admin.addFarm({ name: "صغيرة", governorate: 1, parcels }), /too_small/);
  await assert.rejects(admin.addFarm({ name: "كثيرة", governorate: 1, parcels: Array.from({ length: 301 }, (_, i) => box(`${i}`, 0.001)) }), /too_many_parcels/);
  assert.equal((await admin.farms()).length, farms);
});
