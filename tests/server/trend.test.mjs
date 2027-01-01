// The moderator's dashboard: the last ten weeks of their parcels, and the clear picture before the current one.
import assert from "node:assert/strict";
import { test } from "node:test";

import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";

test("a moderator gets ten weeks of their own parcels, and what was before", async () => {
  const farm = await farmOfItsOwn({ parcels: 2 });
  const moderator = await farm.person("moderator", null);
  for (let week = 12; week >= 4; week--) farm.picture(daysAgo(week * 7 + 2), "healthy");
  farm.picture(daysAgo(16), "healthy");
  farm.picture(daysAgo(9), "not_healthy");
  farm.picture(daysAgo(2), "no_data");

  const { weeks, before } = await moderator.everything("/trend");
  assert.equal(weeks.length, 10);
  assert.deepEqual(
    weeks.slice(-3).map((w) => [w.healthy, w.notHealthy, w.other]),
    [[2, 0, 0], [0, 2, 0], [0, 0, 2]],
  );
  // The clouds keep the not healthy state as the current one; the one before it was healthy.
  assert.deepEqual(before.map((b) => [b.parcel, b.score, b.picture]).sort(), farm.parcels.map((p) => [p, 80, daysAgo(16)]).sort());
});

test("only a moderator may ask for it", async () => {
  const farm = await farmOfItsOwn();
  for (const person of [farm.admin, farm.owners[0], await farm.person("inspector", null)]) await assert.rejects(person.everything("/trend"), /not_allowed/);
});
