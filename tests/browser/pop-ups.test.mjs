import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, open, readable } from "../lib/app.mjs";
import { parcel, who } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

/** A phone that notices when the browser's own question box opens. */
async function phoneOf(username, options) {
  const phone = await app.phone(options);
  phone.boxes = [];
  phone.page.on("dialog", (d) => {
    phone.boxes.push(d.message());
    void d.dismiss();
  });
  await phone.logIn(username);
  await phone.page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return phone;
}

test("logging out asks in the app's own window, and Escape only closes it", async () => {
  const phone = await phoneOf("owner.one");
  const { page } = phone;
  await page.getByRole("tab", { name: /Account/ }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  const window_ = page.getByRole("dialog", { name: "Log out?" });
  await window_.waitFor({ timeout: 5000 });
  assert.deepEqual(phone.boxes, []);

  // The page behind can't be reached with the keyboard.
  await page.waitForFunction(() => document.activeElement?.closest('[aria-modal="true"]'));
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    assert.ok(await page.evaluate(() => !!document.activeElement.closest('[role="dialog"], [aria-modal="true"]')), "the keyboard left the window");
  }
  await page.keyboard.press("Escape");
  await window_.waitFor({ state: "hidden" });
  await readable(page, "Log out");
  assert.match(page.url(), /\/account$/);

  await page.getByRole("button", { name: "Log out" }).click();
  await window_.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("button", { name: "Log in" }).waitFor();
});

test("the window is in Arabic for somebody who reads Arabic", async () => {
  const { page } = await phoneOf("owner.one", { language: "ar" });
  await page.getByRole("tab", { name: /الحساب/ }).click();
  await page.getByRole("button", { name: /تسجيل الخروج/ }).click();
  await readable(page, /تسجيل الخروج؟/);
  assert.equal(await page.getByRole("dialog", { name: /تسجيل الخروج/ }).evaluate((el) => getComputedStyle(el).direction), "rtl");
});

test("“I did it” shows a short message with Undo", async () => {
  const { page } = await phoneOf("owner.one");
  await page.getByRole("tab", { name: /Alerts/ }).click();
  await page.getByRole("button", { name: "I did it" }).click();
  await readable(page, "Moved to Done");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "I did it" }).waitFor();
  const alert = (await (await login("owner.one")).alerts()).find((a) => a.parcel === parcel.canal);
  assert.equal(alert.done, false);
});

test("rejecting a report opens a sheet for the reason, and the inspector gets it", async () => {
  // A report of its own, so that other tests keep theirs.
  const admin = await login("admin.one");
  const inspector = await login("inspector.one");
  const squares = await admin.squares(parcel.palm);
  const square = squares[Math.floor(Math.random() * squares.length)];
  const earlier = (await inspector.requests()).map((r) => r.id);
  await admin.askForReports(who["inspector.one"], [{ parcel: parcel.palm, x: square.x, y: square.y, photos: 1 }]);
  const request = (await inspector.requests()).find((r) => !earlier.includes(r.id));
  await inspector.sendReport({ request: request.id, at: request.middle, crop: null, photos: [await inspector.uploadPhoto(new Uint8Array([255, 216, 255, 224]))] });

  const phone = await phoneOf("admin.one");
  await phone.go("/admin/photos");
  await phone.page.getByRole("button", { name: /^Palm parcel/ }).first().click(); // the newest is the first
  await phone.page.getByRole("button", { name: "Reject" }).click();
  const sheet = phone.page.getByRole("dialog", { name: "Why must it be redone?" });
  await sheet.getByRole("textbox").fill("Only one corner is visible");
  await sheet.getByRole("button", { name: "Reject the report" }).click();
  await sheet.waitFor({ state: "hidden" });
  assert.deepEqual(phone.boxes, []);
  const answer = (await inspector.requests()).find((r) => r.id === request.id);
  assert.deepEqual([answer.state, answer.reason], ["rejected", "Only one corner is visible"]);
});
