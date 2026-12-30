import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { parcel, who } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

const PHOTO = readFileSync(new URL("../files/onion.jpg", import.meta.url));
let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function admin(path, options) {
  const phone = await app.phone(options);
  await phone.logIn("admin.one");
  await phone.page.getByRole("tab").first().waitFor();
  if (path) await phone.go(path);
  return phone;
}

/** A new report of inspector.one that waits for the admin. */
async function report(note) {
  const boss = await login("admin.one");
  const me = await login("inspector.one");
  const earlier = (await me.requests()).map((r) => r.id);
  const squares = await boss.squares(parcel.palm);
  const s = squares[Math.floor(Math.random() * squares.length)];
  await boss.askForReports(who["inspector.one"], [{ parcel: parcel.palm, x: s.x, y: s.y, photos: 2 }]);
  const request = (await me.requests()).find((r) => !earlier.includes(r.id));
  const crop = (await me.crops()).find((c) => c.name === "Onion").id;
  await me.sendReport({ request: request.id, at: request.middle, crop, note, photos: [await me.uploadPhoto(PHOTO), await me.uploadPhoto(PHOTO)] });
  return request.id;
}
const stateOf = async (id) => (await (await login("inspector.one")).requests()).find((r) => r.id === id);

test("what waits for the admin comes first on the dashboard, with the same number as in the menu", async () => {
  await report("first");
  const { page } = await admin();
  const waiting = (await (await login("admin.one")).reports()).filter((r) => !r.review).length;
  const tile = page.getByRole("button", { name: `${waiting} Reports to check` });
  await tile.waitFor();
  assert.match(await page.getByRole("tab", { name: /Reports/ }).textContent(), new RegExp(String(waiting)));
  const farms = await page.getByRole("button", { name: /^\d+ Farms$/ }).boundingBox();
  assert.ok((await tile.boundingBox()).y < farms.y);
  await tile.click();
  await page.waitForURL(/\/reports$/);
});

test("a report has its photos, both crops, the place, the time and the note on one page, and can be approved", async () => {
  const id = await report("الأوراق صفراء");
  const { page } = await admin("/reports");
  await onTop(page, page.getByRole("button", { name: /^Palm parcel/ })).first().click(); // the newest is the first
  await readable(page, "Recorded");
  await readable(page, "Seen");
  await readable(page, "Onion");
  assert.equal(await page.getByRole("button", { name: /^Photo \d of Palm parcel$/ }).count(), 2);
  await page.getByText("الأوراق صفراء").waitFor(); // a note is shown as it was written, not in English letters
  await page.getByText(/^Taken inside the asked square/).waitFor();
  await onTop(page, page.getByText("Inspector 1", { exact: true })).waitFor();
  await page.getByRole("button", { name: "Photo 1 of Palm parcel" }).click();
  await page.getByRole("dialog", { name: "Photo 1 of Palm parcel" }).getByRole("button", { name: "Close" }).first().click();
  await page.getByRole("button", { name: "Approve" }).click();
  await readable(page, "Report approved");
  assert.equal((await stateOf(id)).state, "approved");
});

test("rejecting offers ready reasons, which can be changed", async () => {
  const id = await report();
  const { page } = await admin("/reports");
  await onTop(page, page.getByRole("button", { name: /^Palm parcel/ })).first().click();
  await page.getByRole("button", { name: "Reject" }).click();
  const sheet = page.getByRole("dialog", { name: "Why must it be redone?" });
  await sheet.getByRole("radio", { name: "Too dark" }).click();
  assert.equal(await sheet.getByRole("textbox").inputValue(), "The photos are too dark. Please go in daylight.");
  await sheet.getByRole("radio", { name: "Not clear" }).click();
  await sheet.getByRole("textbox").fill("Not clear, come closer");
  await sheet.getByRole("button", { name: "Reject the report" }).click();
  await readable(page, "Report rejected");
  const answer = await stateOf(id);
  assert.deepEqual([answer.state, answer.reason], ["rejected", "Not clear, come closer"]);
});

test("asking for reports is two steps: squares, then how many photos", async () => {
  const me = await login("inspector.one");
  // Left over from a run that stopped halfway: a square that is already asked can't be chosen.
  for (const r of await me.requests()) if (r.parcel === parcel.long && r.state === "waiting") await (await login("admin.one")).cancelRequest(r.id);
  const earlier = (await me.requests()).map((r) => r.id);
  const { page } = await admin(`/admin/person/${who["inspector.one"]}`);
  await page.getByRole("button", { name: "Ask for reports" }).click();
  await readable(page, "Tap a parcel to choose its squares.");
  await onTop(page, page.getByTestId(`shape-${parcel.long}`)).click();
  await readable(page, "Tap every square to visit");
  const next = page.getByRole("button", { name: "Next" });
  assert.equal(await next.isDisabled(), true);
  const squares = onTop(page, page.locator('polygon[fill="#17824F"]'));
  await squares.nth(30).click();
  await squares.nth(60).click();
  await readable(page, "2 squares chosen");
  await next.click();
  await readable(page, "How many photos?");
  await page.getByRole("button", { name: "More photos" }).first().click();
  await page.getByRole("button", { name: "Ask for 2 reports" }).click();
  await readable(page, "2 reports asked.");
  const made = (await me.requests()).filter((r) => !earlier.includes(r.id));
  assert.deepEqual(made.map((r) => r.photos).sort(), [3, 4]);
  assert.ok(made.every((r) => r.parcel === parcel.long));
  // Not answered yet: it can be taken back.
  for (let left = 2; left > 0; left--) {
    await onTop(page, page.getByRole("button", { name: /^Cancel request: Long parcel/ })).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel request" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForTimeout(500);
  }
  assert.equal((await me.requests()).filter((r) => !earlier.includes(r.id)).length, 0);
});
