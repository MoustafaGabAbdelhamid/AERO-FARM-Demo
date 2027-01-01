import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { farm, names, parcel, who } from "../lib/names.mjs";
import { visit } from "../made-up/visit.mjs";
import { login, Refused } from "../lib/server.mjs";

const PHOTO = readFileSync(new URL("../files/wheat.jpg", import.meta.url));
const FAR = [22.4, 28.6];

test("an inspector sees only their own requests", async () => {
  // Other tests ask for more reports on the Palm parcel, and cancel some elsewhere.
  const requests = (await (await login("inspector.one")).requests()).filter((r) => r.parcel !== parcel.palm && r.state !== "cancelled");
  assert.deepEqual(Object.fromEntries(names(requests, "parcel").map((n) => [n, requests.find((r) => r.parcel === parcel[n]).state])), {
    canal: "waiting",
    house: "rejected",
    long: "pending",
    south: "approved",
  });
  assert.ok(requests.find((r) => r.parcel === parcel.house).reason, "the reason of the rejection");
  assert.ok((await (await login("inspector.two")).requests()).every((r) => r.inspector === who["inspector.two"]));
});

test("the place is right in the asked square, and wrong far away", async () => {
  const me = await login("inspector.one");
  const request = (await me.requests()).find((r) => r.parcel === parcel.canal);
  assert.equal((await me.checkPlace(request.id, request.middle)).ok, true);
  assert.equal((await me.checkPlace(request.id, FAR)).ok, false);
  // The tolerance for GPS is never more than 15 m, however bad the phone says its GPS is.
  const [lat, lng] = request.middle;
  assert.equal((await me.checkPlace(request.id, [lat + 0.0005, lng], 500)).ok, false);
});

test("the whole path: asked, refused for a wrong place or too few photos, sent, rejected, sent again, approved", async (t) => {
  const admin = await login("admin.one");
  const me = await login("inspector.two");
  const other = await login("inspector.one");

  // The Hill Farm has no picture yet, so its squares are unknown. Use one of the Green Farm.
  const access = await admin.give(who["inspector.two"], farm.green);
  t.after(() => admin.takeAway(access));
  const earlier = (await me.requests()).map((r) => r.id);
  const moderator = await login("moderator.one");
  const [square] = await moderator.squares(parcel.palm);
  await visit(admin, moderator, who["inspector.two"], [{ parcel: parcel.palm, x: square.x, y: square.y, photos: 2 }]);
  const mine = async () => (await me.requests()).find((r) => r.parcel === parcel.palm && !earlier.includes(r.id));
  const request = await mine();
  assert.equal(request.state, "waiting");

  const crop = (await me.crops()).find((c) => c.name === "Wheat").id;
  const report = { request: request.id, number: crypto.randomUUID(), at: request.middle, crop, photos: [await me.uploadPhoto(request.id, PHOTO), await me.uploadPhoto(request.id, PHOTO)] };
  await assert.rejects(me.sendReport({ ...report, at: FAR }));
  await assert.rejects(me.sendReport({ ...report, photos: report.photos.slice(1) }));
  await assert.rejects(other.sendReport(report));
  assert.equal((await mine()).state, "waiting");

  await me.sendReport(report);
  assert.equal((await mine()).state, "pending");
  // Sent again after a lost answer: it succeeds and counts once. Another report on it is refused.
  await me.sendReport(report);
  await assert.rejects(me.sendReport({ ...report, number: crypto.randomUUID() }), /already_sent/);

  const sent = async () => (await admin.reports()).filter((r) => r.request === request.id);
  const [first, ...more] = await sent();
  assert.equal(more.length, 0);
  await assert.rejects(me.review(first.id, true), Refused);
  await admin.review(first.id, false, "too dark");
  assert.deepEqual([(await mine()).state, (await mine()).reason], ["rejected", "too dark"]);

  await me.sendReport({ ...report, number: crypto.randomUUID(), photos: [await me.uploadPhoto(request.id, PHOTO), await me.uploadPhoto(request.id, PHOTO)] });
  await admin.review((await sent()).find((r) => !r.review).id, true);
  assert.equal((await mine()).state, "approved");

  // Photos: the inspector and the admin can open them, another inspector can't.
  assert.equal(await me.photo(first.photos[0]), PHOTO.length);
  assert.equal(await admin.photo(first.photos[0]), PHOTO.length);
  await assert.rejects(other.photo(first.photos[0]), Refused);
  assert.ok((await other.reports()).every((r) => r.inspector === who["inspector.one"]));
});

test("photos go only to an own open request, and the same photo sent twice is one", async () => {
  const me = await login("inspector.one");
  const other = await login("inspector.two");
  const requests = await me.requests();
  const open = requests.find((r) => r.state === "waiting");
  await assert.rejects(other.uploadPhoto(open.id, PHOTO), Refused);
  await assert.rejects(me.uploadPhoto(requests.find((r) => r.state === "approved").id, PHOTO), Refused);
  await assert.rejects(me.uploadPhoto(open.id, new TextEncoder().encode("<svg>not a photo</svg>")), /not_a_photo/);
  const number = crypto.randomUUID();
  const path = await me.uploadPhoto(open.id, PHOTO, number);
  assert.equal(await me.uploadPhoto(open.id, PHOTO, number), path);
  assert.ok(path.startsWith(who["inspector.one"]));
});

test("an inspector changes nothing about farms, crops, access or people", async () => {
  const me = await login("inspector.one");
  await assert.rejects(me.renameFarm(farm.green, "x"), Refused);
  await assert.rejects(me.changeCrop(parcel.canal, 1), Refused);
  await assert.rejects(me.give(who["inspector.one"], farm.hill), Refused);
  await assert.rejects(me.askForReports(who["inspector.one"], []), Refused);
  await assert.rejects(me.cancelRequest((await me.requests())[0].id), Refused);
  await assert.rejects(me.addPerson({ fullName: "x", role: "moderator", username: "made.by.insp" }), Refused);
  assert.deepEqual(await me.alerts(), []);
});
