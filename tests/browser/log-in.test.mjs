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

test("the plain address opens the login page for a visitor", async () => {
  const phone = await app.phone();
  for (const address of ["/", "/account", "/admin/people"]) {
    await phone.go(address);
    await readable(phone.page, "See how your land is doing");
  }
});

test("a wrong password says so", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.one", "wrong-password");
  await readable(phone.page, /Wrong username or password/);
});

test("a visitor chooses the language before logging in", async () => {
  const phone = await app.phone();
  await phone.go("/login");
  await readable(phone.page, "See how your land is doing");
  await phone.page.getByRole("button", { name: "العربية" }).click(); // only the other language is offered
  await readable(phone.page, "اعرف حالة أرضك");
  await readable(phone.page, /اسأل الشخص الذي أعطاك اسم المستخدم/);
  // The eye of the password box stays on the right.
  const [box, eye] = [await phone.page.locator("input").nth(1).boundingBox(), await phone.page.getByRole("button", { name: "إظهار كلمة المرور" }).boundingBox()];
  assert.ok(eye.x > box.x + box.width / 2, `${eye.x} ${box.x}`);
  await phone.page.getByRole("button", { name: "English" }).waitFor();
});

test("the login button says what is missing", async () => {
  const { page, go } = await app.phone();
  await go("/login");
  const button = page.getByRole("button", { name: "Log in" });
  await button.click();
  await readable(page, "Write your username");
  await readable(page, "Write your password");
  await page.locator("input").nth(0).fill("owner.one");
  assert.equal(await page.getByText("Write your username").count(), 0);
  await button.click();
  await readable(page, "Write your password");
});

test("everything fits on a small phone", async () => {
  const { page, go } = await app.phone({ width: 360, height: 640 });
  await go("/login");
  await readable(page, "See how your land is doing");
  const box = await page.getByRole("button", { name: "Log in" }).boundingBox();
  assert.ok(box.y + box.height <= 640, `the button ends at ${box.y + box.height}`);
});

for (const [who, username] of [["a visitor", null], ["an owner", "owner.one"]])
  test(`${who} gets our own page for a wrong address, with a way back`, async () => {
    const phone = await app.phone();
    if (username) {
      await phone.logIn(username);
      await phone.page.getByRole("tab").first().waitFor();
    }
    for (const address of ["/no/such/page", "/_sitemap"]) {
      await phone.go(address);
      await readable(phone.page, "This page doesn’t exist");
    }
    await phone.page.getByRole("button", { name: "Go to the start" }).click();
    await readable(phone.page, username ? "1 of 2 parcels needs you" : "See how your land is doing");
  });

test("Account says how to close an account", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.one");
  await phone.page.getByRole("tab", { name: /Account/ }).click();
  await readable(phone.page, /To close your account, ask the Admin/);
});
