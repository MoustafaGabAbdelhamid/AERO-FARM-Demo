import assert from "node:assert/strict";
import { test } from "node:test";

import { farm, names, parcel, who } from "../lib/names.mjs";
import { login, Refused } from "../lib/server.mjs";

test("an owner sees only their own alerts, one for each parcel in trouble", async () => {
  const one = await login("owner.one");
  const alerts = await one.alerts();
  assert.deepEqual(names(alerts, "parcel"), ["canal"]);
  assert.ok(alerts.every((a) => a.owner === who["owner.one"]));
  assert.deepEqual(names(await (await login("owner.two")).alerts(), "parcel"), ["canal", "house"]);
});

test("“I did it” on a shared parcel is only for the owner who tapped it, and can be undone", async () => {
  const one = await login("owner.one");
  const two = await login("owner.two");
  const mine = async (me) => (await me.alerts()).find((a) => a.parcel === parcel.canal);
  const alert = await mine(one);
  await one.setAlertDone(alert.id, true);
  assert.equal((await mine(one)).done, true);
  assert.equal((await mine(two)).done, false);
  await one.setAlertDone(alert.id, false);
  assert.equal((await mine(one)).done, false);
});

test("an owner can't touch somebody else's alert", async () => {
  const theirs = (await (await login("owner.two")).alerts())[0];
  await assert.rejects((await login("owner.one")).setAlertDone(theirs.id, true), Refused);
});

test("an owner reads no requests, reports, photos or sensor boxes of other parcels", async () => {
  const me = await login("owner.one");
  assert.deepEqual(await me.requests(), []);
  assert.deepEqual(await me.reports(), []);
  const [report] = (await (await login("admin.one")).reports()).filter((r) => r.parcel === parcel.long);
  await assert.rejects(me.photo(report.photos[0]), Refused);
  assert.deepEqual((await (await login("owner.new")).sensorBoxes()), []);
});

test("an owner changes nothing about farms, crops, people or requests", async () => {
  const me = await login("owner.one");
  await assert.rejects(me.renameFarm(farm.green, "x"), Refused);
  await assert.rejects(me.changeCrop(parcel.canal, 1), Refused);
  await assert.rejects(me.give(who["owner.one"], farm.green, parcel.house), Refused);
  await assert.rejects(me.setActive(who["owner.two"], false), Refused);
  await assert.rejects(me.addPerson({ fullName: "x", role: "moderator", username: "made.by.owner" }), Refused);
  await assert.rejects(me.newPassword(who["owner.two"]), Refused);
  await assert.rejects(me.askForReports(who["inspector.one"], []), Refused);
  await assert.rejects(me.nameInEnglish("farms", farm.green, "x"), Refused);
});
