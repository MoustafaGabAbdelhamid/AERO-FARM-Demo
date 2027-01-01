// Crop health is the moderators' work. The admin sees it only on a suggestion that waits for an answer.
import assert from "node:assert/strict";
import { test } from "node:test";

import { farmOfItsOwn, daysAgo } from "../lib/farm-of-its-own.mjs";
import { login, Refused } from "../lib/server.mjs";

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
