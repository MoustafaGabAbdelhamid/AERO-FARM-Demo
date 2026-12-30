// Push messages: who gets one, about what, and in which language. A small server here plays Expo's part.
import assert from "node:assert/strict";
import { test } from "node:test";

import { sql } from "../lib/copy-ours.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";

const queued = (token) => JSON.parse(sql(`select coalesce(json_agg(m), '[]') from private.push_queue q, jsonb_array_elements(q.messages) m where m ->> 'to' = '${token}'`));
const phone = async (person) => {
  const token = `ExponentPushToken[${crypto.randomUUID()}]`;
  await person.send("PUT", "/push", { token, platform: "android" });
  return token;
};

test("an owner gets one message when a parcel gets into trouble, not one every week, in their language", async () => {
  const farm = await farmOfItsOwn();
  const [owner] = farm.owners;
  await owner.setLanguage("ar");
  const token = await phone(owner);
  farm.picture(daysAgo(16), "healthy");
  assert.deepEqual(queued(token), []);
  farm.picture(daysAgo(9), "not_healthy");
  farm.picture(daysAgo(2), "not_healthy");
  const [message, ...more] = queued(token);
  assert.deepEqual([more.length, message.title, message.body, message.data.screen], [0, "أرض 1 غير سليمة", "نقص المياه. اضغط لترى المكان.", "alerts"]);
});

test("an inspector gets one message for several squares, and one when a report must be redone", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "healthy");
  const inspector = await farm.person("inspector", null);
  await inspector.setLanguage("en");
  const token = await phone(inspector);
  const s = await farm.admin.squares(farm.parcels[0]);
  await farm.admin.askForReports(inspector.id, s.slice(0, 3).map(({ x, y }) => ({ parcel: farm.parcels[0], x, y, photos: 1 })));
  assert.deepEqual(queued(token).map((m) => m.title), ["New reports: 3"]);
  const [request] = await inspector.requests();
  await inspector.sendReport({ request: request.id, at: request.middle, crop: null, photos: [await inspector.uploadPhoto(request.id, new Uint8Array([255, 216, 255, 224]))] });
  const report = (await farm.admin.reports()).find((r) => r.request === request.id);
  await farm.admin.review(report.id, false, "Too dark");
  const last = queued(token).at(-1);
  assert.deepEqual([last.title, last.body, last.data], ["Redo the report: أرض 1", "Too dark", { screen: "request", id: request.id }]);
});

test("no message after logging out, for somebody switched off, or after a new password", async () => {
  const farm = await farmOfItsOwn({ owners: 3 });
  const [left, off, reset] = farm.owners;
  const tokens = await Promise.all(farm.owners.map(phone));
  await left.send("DELETE", "/push", { token: tokens[0] });
  await farm.admin.setActive(off.id, false);
  await farm.admin.send("POST", `/admin/people/${reset.id}/password`, {});
  farm.picture(daysAgo(2), "not_healthy");
  assert.deepEqual(tokens.map((t) => queued(t).length), [0, 0, 0]);
});
