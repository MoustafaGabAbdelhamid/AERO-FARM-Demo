import assert from "node:assert/strict";
import { test } from "node:test";

import { border } from "../made-up/data.mjs";
import { farm, names, parcel, who } from "../lib/names.mjs";
import { login, Refused } from "../lib/server.mjs";

const unique = () => `made.up.${Math.random().toString(36).slice(2, 8)}`;

test("a new person can log in, sees what they get, and loses it again", async () => {
  const admin = await login("admin.one");
  const username = unique();
  const made = await admin.addPerson({ fullName: "شخص جديد", role: "farm_owner", username });
  const me = await login(username, made.password);
  await me.choosePassword("their-own-choice");
  assert.deepEqual(await me.parcels(), []);

  const access = await admin.give(made.profileId, farm.green, parcel.long);
  assert.deepEqual(names(await me.parcels()), ["long"]);
  await admin.takeAway(access);
  assert.deepEqual(await me.parcels(), []);
});

test("an owner gets single parcels, never a whole farm", async () => {
  await assert.rejects((await login("admin.one")).give(who["owner.new"], farm.green));
});

test("a new password works and the old one stops", async () => {
  const admin = await login("admin.one");
  const username = unique();
  const made = await admin.addPerson({ fullName: "شخص جديد", role: "moderator", username });
  const { password } = await admin.newPassword(made.profileId);
  await assert.rejects(login(username, made.password), Refused);
  assert.equal((await (await login(username, password)).me()).username, username);
});

test("a username can't be used twice, and nobody makes an admin", async () => {
  const admin = await login("admin.one");
  await assert.rejects(admin.addPerson({ fullName: "x", role: "farm_owner", username: "owner.one" }));
  await assert.rejects(admin.addPerson({ fullName: "x", role: "admin", username: unique() }));
});

test("a switched-off person sees nothing at once, and everything again after", async () => {
  const admin = await login("admin.one");
  const me = await login("moderator.two");
  assert.deepEqual(names(await me.parcels()), ["canal"]);
  await admin.setActive(who["moderator.two"], false);
  assert.deepEqual(await me.parcels(), []);
  assert.deepEqual(await me.squares(parcel.canal), []);
  await admin.setActive(who["moderator.two"], true);
  assert.deepEqual(names(await me.parcels()), ["canal"]);
});

test("a farm can be added, renamed, and seen only by the people who get it", async () => {
  const admin = await login("admin.one");
  const name = `مزرعة ${unique()}`;
  const [place] = await admin.governorates();
  const parcels = [{ name: "أرض ١", crop_id: null, geometry: border([28.9, 22.7], [[0, 0], [8, 0], [8, 8], [0, 8]]) }];
  const id = await admin.addFarm({ name, governorate: place.id, parcels });
  await assert.rejects(admin.addFarm({ name, governorate: place.id, parcels }), undefined, "the same name twice");
  await admin.renameFarm(id, `${name} ٢`);
  assert.equal((await admin.farms()).find((f) => f.id === id).name, `${name} ٢`);
  assert.ok(!(await (await login("moderator.one")).farms()).some((f) => f.id === id));
});

test("a crop can be changed", async () => {
  const admin = await login("admin.one");
  const cropOf = async () => (await admin.parcels()).find((p) => p.id === parcel.east).crop;
  const id = async (name) => (await admin.crops()).find((c) => c.name === name).id;
  assert.equal(await cropOf(), "Maize");
  await admin.changeCrop(parcel.east, await id("Onion"));
  assert.equal(await cropOf(), "Onion");
  await admin.changeCrop(parcel.east, await id("Maize"));
});
