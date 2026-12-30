import assert from "node:assert/strict";
import { test } from "node:test";

import { farm, parcel, who } from "../lib/names.mjs";
import { login, Refused } from "../lib/server.mjs";

test("a moderator gets scores and forecasts", async () => {
  const states = (await (await login("moderator.one")).states()).filter((s) => s.parcel === parcel.canal);
  assert.deepEqual(states.map((s) => s.when).sort(), ["in 2 weeks", "next week", "now"]);
  const now = states.find((s) => s.when === "now");
  assert.equal(now.state, "not_healthy");
  assert.ok(now.score > 0 && now.score < 100);
});

test("the squares of a parcel add up", async () => {
  const me = await login("moderator.one");
  // 15 x 11 or 12 squares of 10 m, drawn by hand in made-up/data.mjs. Squares on the edge count from a quarter.
  const squares = await me.squares(parcel.canal);
  assert.ok(squares.length >= 165 && squares.length <= 210, `${squares.length} squares`);
  assert.equal(new Set(squares.map((s) => `${s.x}:${s.y}`)).size, squares.length);
});

test("a moderator changes nothing about farms, crops, requests, reports or people", async () => {
  const me = await login("moderator.one");
  await assert.rejects(me.renameFarm(farm.green, "x"), Refused);
  await assert.rejects(me.changeCrop(parcel.canal, 1), Refused);
  await assert.rejects(me.askForReports(who["inspector.one"], []), Refused);
  await assert.rejects(me.setActive(who["owner.one"], false), Refused);
  await assert.rejects(me.newPassword(who["owner.one"]), Refused);
  await assert.rejects(me.addPerson({ fullName: "x", role: "farm_owner", username: "made.by.mod" }), Refused);
  const waiting = (await (await login("admin.one")).reports()).find((r) => !r.review);
  await assert.rejects(me.review(waiting.id, true), Refused);
  assert.deepEqual(await me.alerts(), []);
});
