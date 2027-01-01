// An open request goes to another inspector, in one step.
import assert from "node:assert/strict";
import { test } from "node:test";

import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { sql } from "../lib/copy-ours.mjs";

const PHOTO = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");

async function asked() {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  const first = await farm.person("inspector", null);
  const second = await farm.person("inspector", null);
  const [square] = await farm.squares(farm.parcels[0]);
  await farm.visit(first.id, farm.parcels[0], [square], 2);
  const request = (await first.requests()).find((r) => r.state === "waiting");
  return { farm, first, second, request };
}
const move = (admin, request, inspector) => admin.send("POST", `/admin/requests/${request}/inspector`, { inspector });

test("another inspector takes an open request: the same square and photos, and it is in the activity list", async () => {
  const { farm, first, second, request } = await asked();
  const { admin } = farm;
  assert.ok((await admin.send("GET", `/admin/requests/${request.id}/inspectors`)).inspectors.some((p) => p.id === second.id && p.open === 0));
  const { id } = await move(admin, request.id, second.id);
  assert.equal((await first.requests()).find((r) => r.id === request.id).state, "cancelled");
  const taken = (await second.requests()).find((r) => r.id === id);
  assert.deepEqual([taken.state, taken.photos, taken.middle], ["waiting", 2, request.middle]);
  assert.equal(sql(`select count(*) from public.activity where what = 'requests_moved' and person_id = '${second.id}'`).trim(), "1");
  // The request that moved can't move again.
  await assert.rejects(move(admin, request.id, second.id), /cannot_change/);
  assert.deepEqual((await admin.send("GET", `/admin/requests/${request.id}/inspectors`)).inspectors, []);
});

test("an inspector who can't see the parcel is refused, and so is the one who has it", async () => {
  const { farm, first, request } = await asked();
  const other = await farmOfItsOwn();
  const stranger = await other.person("inspector", null);
  await assert.rejects(move(farm.admin, request.id, stranger.id), /no_access/);
  await assert.rejects(move(farm.admin, request.id, first.id), /cannot_change/);
  await assert.rejects(move(farm.admin, request.id, farm.owners[0].id), /no_access/);
  assert.equal((await first.requests()).find((r) => r.id === request.id).state, "waiting");
});

test("two admins at the same time make one request", async () => {
  const { farm, second, request } = await asked();
  const third = await farm.person("inspector", null);
  const done = await Promise.allSettled([move(farm.admin, request.id, second.id), move(farm.admin, request.id, third.id)]);
  assert.deepEqual(done.map((d) => d.status).sort(), ["fulfilled", "rejected"]);
  assert.equal([...(await second.requests()), ...(await third.requests())].filter((r) => r.state === "waiting").length, 1);
});

test("a report that the first inspector made before still arrives, marked", async () => {
  const { farm, first, second, request } = await asked();
  const photos = await Promise.all([1, 2].map(() => first.uploadPhoto(request.id, PHOTO)));
  const madeAt = new Date().toISOString();
  await move(farm.admin, request.id, second.id);
  await first.send("POST", `/requests/${request.id}/report`, { number: crypto.randomUUID(), lat: request.middle[0], lng: request.middle[1], accuracy: 5, crop: null, secondCrop: null, note: "", photos, madeAt });
  assert.equal(sql(`select after_cancelling from public.inspections where request_id = '${request.id}'`).trim(), "t");
});
