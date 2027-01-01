// Crop health is the moderators' work. The admin sees it only on a suggestion that waits for an answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { farmOfItsOwn, daysAgo } from "../lib/farm-of-its-own.mjs";
import { login, Refused } from "../lib/server.mjs";

const PHOTO = readFileSync(new URL("../files/wheat.jpg", import.meta.url));
const health = async (admin, id) => (await admin.send("GET", `/admin/suggestions/${id}`)).health;

async function waiting(farm) {
  const moderator = await farm.person("moderator", null);
  const squares = await moderator.squares(farm.parcels[0]);
  const reason = `why ${crypto.randomUUID().slice(0, 8)}`;
  await moderator.send("POST", "/suggestions", { parcel: farm.parcels[0], squares: [{ x: squares[0].x, y: squares[0].y }], reason });
  const { suggestions } = await farm.admin.send("GET", "/suggestions");
  return { moderator, squares, id: suggestions.find((s) => s.reason === reason).id };
}

test("a waiting suggestion shows the admin its parcel's current state and squares, and no score or forecast", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(9), "healthy");
  farm.picture(daysAgo(2), "not_healthy");
  const { squares, id } = await waiting(farm);
  const seen = await health(farm.admin, id);
  assert.deepEqual([seen.state, seen.cause, seen.picture, seen.clouds], ["not_healthy", "water", daysAgo(2), false]);
  assert.equal(seen.squares.length, squares.length);
  assert.deepEqual(Object.keys(seen.squares[0]).sort(), ["cause", "lat", "level", "lng", "now", "square", "x", "y"]);
  assert.equal(JSON.stringify(seen).includes("score"), false);
});

test("after the answer the health is gone, and only an admin ever gets it", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  const { moderator, id } = await waiting(farm);
  for (const username of ["moderator.one", "owner.one", "inspector.one"]) await assert.rejects((await login(username)).send("GET", `/admin/suggestions/${id}`), Refused, username);
  await assert.rejects(moderator.send("GET", `/admin/suggestions/${id}`), Refused);
  await farm.admin.send("POST", `/admin/suggestions/${id}`, { accept: false, answer: "not now" });
  assert.equal(await health(farm.admin, id), null);
});

test("nobody asks for reports directly, the admin included: a visit starts from a suggestion", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "healthy");
  const inspector = await farm.person("inspector", null);
  const [s] = await farm.squares(farm.parcels[0]);
  await assert.rejects(farm.admin.send("POST", "/admin/requests", { inspector: inspector.id, squares: [{ parcel: farm.parcels[0], x: s.x, y: s.y, photos: 1 }] }), /not_allowed/);
  await assert.rejects(farm.admin.send("POST", "/admin/requests", {}), /not_allowed/);
  assert.deepEqual(await inspector.requests(), []);
});

test("no call gives the admin a state, a score, a forecast, a square, a week, an alert or what an owner did", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(9), "healthy");
  farm.picture(daysAgo(2), "not_healthy");
  const [parcel] = farm.parcels;
  const [owner] = farm.owners;
  await owner.setAlertDone((await owner.alerts())[0].id, true);
  const inspector = await farm.person("inspector", null);
  await farm.visit(inspector.id, parcel, [(await farm.squares(parcel))[0]]);
  const [request] = await inspector.requests();
  await inspector.sendReport({ request: request.id, at: request.middle, crop: null, photos: [await inspector.uploadPhoto(request.id, PHOTO)] });
  const get = (path) => farm.admin.send("GET", path);

  const mine = (list) => list.filter((p) => p.farm === farm.id || p.farmId === farm.id || p.id === parcel);
  for (const p of mine((await get("/parcels")).parcels)) assert.deepEqual([p.states, p.clouds], [[], false]);
  assert.deepEqual((await get(`/parcels/${parcel}`)).parcel.states, []);
  assert.deepEqual((await get(`/parcels/${parcel}/squares`)).squares, []);
  await assert.rejects(get(`/parcels/${parcel}/weeks`), /not_allowed/);
  assert.deepEqual((await get(`/parcels/${parcel}/owners`)).owners, []);
  assert.deepEqual((await get("/alerts")).alerts, []);

  // Every other list the admin reads: nothing in it tells how the crop is.
  const [access] = (await get("/access")).access.filter((a) => a.person === inspector.id);
  const report = (await get("/reports")).reports.find((r) => r.request === request.id || r.requestId === request.id);
  const paths = ["/me", "/lists", "/farms", "/people", "/access", "/suggestions", "/requests", "/reports", "/sensors", `/farms/${farm.id}/owners`, `/farms/${farm.id}/picture`,
    `/admin/access/${access.id}/requests`, `/admin/farms/${farm.id}/archive`, `/admin/farms/${farm.id}/people`, `/admin/farms/${farm.id}/problems`, `/admin/farms/${farm.id}/pictures`,
    "/admin/parcels", `/admin/parcels/${parcel}/inspectors`, `/admin/reports/${report.id}/crop`, "/admin/activity", "/admin/warnings", "/admin/errors"];
  for (const path of paths) {
    const text = JSON.stringify(await get(path));
    assert.doesNotMatch(text, /"(states?|score|vegetation|chlorophyll|water|salinity|cause|now|week_?1|week_?2)":"?(healthy|not_healthy|transition|no_data|water|vegetation|chlorophyll|salinity|\d)/i, path);
  }
});

test("names and owners still reach the admin, and the results still reach the moderator", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  const moderator = await farm.person("moderator", null);
  const owners = (await farm.admin.send("GET", `/farms/${farm.id}/owners`)).owners;
  assert.equal(owners.length, 1);
  assert.ok(owners[0].name);
  const [square] = await farm.squares(farm.parcels[0]);
  await moderator.send("POST", "/suggestions", { parcel: farm.parcels[0], squares: [{ x: square.x, y: square.y }], reason: "who made this" });
  assert.ok((await farm.admin.send("GET", "/suggestions")).suggestions.find((s) => s.reason === "who made this").madeBy);
  assert.equal((await moderator.send("GET", `/parcels/${farm.parcels[0]}`)).parcel.states.find((s) => s.when === "now").state, "not_healthy");
  assert.ok((await moderator.squares(farm.parcels[0])).length > 0);
  assert.equal((await moderator.history(farm.parcels[0])).length, 1);
});
