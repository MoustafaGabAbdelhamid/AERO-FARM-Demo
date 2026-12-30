import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, open, readable } from "../lib/app.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

test("an owner logs in and reads what needs them, in English", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.one");
  await readable(phone.page, "1 of 2 parcels needs you");
  assert.deepEqual(phone.problems, []);
  assert.deepEqual(phone.outside, []);
});

test("an owner logs in and reads what needs them, in Arabic", async () => {
  const phone = await app.phone({ language: "ar" });
  await phone.logIn("owner.one");
  await readable(phone.page, "واحدة من أرضيك تحتاجك");
  assert.equal(await phone.page.evaluate(() => document.documentElement.dir), "rtl");
});

test("a wrong password says so", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.one", "wrong-password");
  await readable(phone.page, /Wrong username or password/);
});
