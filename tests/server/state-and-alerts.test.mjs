// The current state is the last clear one, and each owner has at most one open alert for a parcel.
import assert from "node:assert/strict";
import { test } from "node:test";

import { sql } from "../lib/copy-ours.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";

const now = async (me) => (await me.states()).find((s) => s.when === "now");
const open = (list) => list.filter((a) => !a.done && !a.better);

test("clouds never hide the last clear state, and are named beside it", async () => {
  const farm = await farmOfItsOwn();
  const [owner] = farm.owners;
  const moderator = await farm.person("moderator", null);
  assert.deepEqual(await owner.states(), []); // no clear picture yet: no state
  farm.picture(daysAgo(16), "no_data");
  assert.deepEqual(await owner.states(), []);
  farm.picture(daysAgo(9), "not_healthy");
  farm.picture(daysAgo(2), "no_data");
  for (const me of [owner, moderator]) {
    const s = await now(me);
    assert.deepEqual([s.state, s.picture, s.clouds], ["not_healthy", daysAgo(9), true]);
    const squares = await me.squares(farm.parcels[0]);
    assert.ok(squares.length > 20 && squares.every((q) => q.state === "not_healthy"), "the squares are of the same picture");
  }
  sql(`insert into public.cloudy_weeks values ('${farm.id}', date_trunc('week', now())::date)`); // the whole farm under clouds
  assert.equal((await now(owner)).picture, daysAgo(9));
  assert.equal((await moderator.history(farm.parcels[0])).filter((w) => w.state === "no_data").length >= 2, true);
});

test("weeks in trouble are one alert with the newest date, and it closes when the parcel is better", async () => {
  const farm = await farmOfItsOwn();
  const [owner] = farm.owners;
  for (const day of [30, 23, 16]) farm.picture(daysAgo(day), "not_healthy");
  let alerts = await owner.alerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].picture, daysAgo(16));
  farm.picture(daysAgo(9), "no_data"); // clouds change nothing
  assert.deepEqual(await owner.alerts(), alerts);
  farm.picture(daysAgo(2), "healthy");
  alerts = await owner.alerts();
  assert.deepEqual([alerts.length, alerts[0].better, alerts[0].done], [1, true, false]);
});

test("after “I did it” a new alert comes only for a picture taken 14 days later or more", async () => {
  const farm = await farmOfItsOwn({ owners: 2 });
  const [one, two] = farm.owners;
  farm.picture(daysAgo(40), "not_healthy");
  await one.setAlertDone((await one.alerts())[0].id, true);
  sql(`update public.alerts set read_at = now() - interval '38 days' where owner_id = '${one.id}'`);
  assert.equal(open(await two.alerts()).length, 1, "the other owner's alert stays open");
  farm.picture(daysAgo(33), "not_healthy");
  farm.picture(daysAgo(25), "not_healthy"); // 13 days after "I did it"
  assert.equal(open(await one.alerts()).length, 0);
  farm.picture(daysAgo(24), "not_healthy");
  assert.equal(open(await one.alerts()).length, 1);
  assert.equal(open(await two.alerts()).length, 1);
});

test("a push goes out once for new trouble, not again every week", async () => {
  const farm = await farmOfItsOwn();
  const [owner] = farm.owners;
  sql(`insert into public.push_tokens (profile_id, token, platform) values ('${owner.id}', 'ExponentPushToken[${crypto.randomUUID()}]', 'android')`);
  const waiting = () => Number(sql(`select count(*) from private.push_queue where messages::text like '%${farm.name.slice(-6)}%' or messages::text like '%أرض 1%'`));
  const before = waiting();
  for (const day of [16, 9, 2]) farm.picture(daysAgo(day), "not_healthy");
  assert.equal(waiting() - before, 1);
});

test("an archived farm disappears for everybody but the admin, and comes back with the same access", async () => {
  const farm = await farmOfItsOwn();
  const [owner] = farm.owners;
  const moderator = await farm.person("moderator", null);
  farm.picture(daysAgo(2), "not_healthy");
  sql(`update public.farms set archived_at = now() where id = '${farm.id}'`);
  for (const me of [owner, moderator]) assert.deepEqual([await me.farms(), await me.parcels(), await me.states(), await me.squares(farm.parcels[0])], [[], [], [], []]);
  assert.deepEqual(await owner.alerts(), []);
  assert.ok((await farm.admin.farms()).some((f) => f.id === farm.id));
  sql(`update public.farms set archived_at = null where id = '${farm.id}'`);
  assert.equal((await owner.parcels()).length, 1);
  assert.equal((await owner.alerts()).length, 1);
});
