import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { parcel, who } from "../lib/names.mjs";
import { newRequest } from "../lib/requests.mjs";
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
async function report(note, seen = "Onion", second = null) {
  const me = await login("inspector.one");
  const request = await newRequest("palm", 2);
  const crops = await me.crops();
  const crop = (name) => crops.find((c) => c.name === name)?.id ?? null;
  await me.sendReport({ request: request.id, at: request.middle, crop: crop(seen), secondCrop: crop(second), note, photos: [await me.uploadPhoto(request.id, PHOTO), await me.uploadPhoto(request.id, PHOTO)] });
  return request.id;
}
const stateOf = async (id) => (await (await login("inspector.one")).requests()).find((r) => r.id === id);

test("what waits for the admin comes first on the dashboard, with the same number as in the menu", async () => {
  await report("first");
  const { page } = await admin();
  const boss = await login("admin.one");
  const waiting = (await boss.reports()).filter((r) => !r.review && r.request).length;
  const suggested = (await boss.send("GET", "/suggestions")).suggestions.filter((s) => s.state === "waiting").length;
  const tile = page.getByRole("button", { name: `${waiting} Reports to check` });
  await tile.waitFor();
  assert.match(await page.getByRole("tab", { name: /Reports/ }).textContent(), new RegExp(String(waiting + suggested)));
  const farms = await page.getByRole("button", { name: /^\d+ Farms$/ }).boundingBox();
  assert.ok((await tile.boundingBox()).y < farms.y);
  await tile.click();
  await page.waitForURL(/\/reports\?part=check$/);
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
  // Approving never changes the crop. The question comes after it, and "not now" keeps a button.
  const question = page.getByRole("dialog", { name: "Approved. Change the crop to Onion too?" });
  await question.waitFor();
  const boss = await login("admin.one");
  const recorded = async () => (await boss.parcels()).find((p) => p.id === parcel.palm).crop;
  const before = await recorded();
  assert.equal((await stateOf(id)).state, "approved");
  await question.getByRole("button", { name: /^Not now, keep/ }).click();
  assert.equal(await recorded(), before);
  await page.getByRole("button", { name: "Update the crop" }).click();
  await page.getByRole("dialog", { name: "Change the crop to Onion?" }).getByRole("button", { name: "Change to Onion" }).click();
  await readable(page, /^The crop is now Onion\./);
  assert.equal(await recorded(), "Onion");
  await page.getByText(/^Changed by Admin 1,/).waitFor();
  await page.getByRole("button", { name: /^Undo, back to/ }).click();
  await page.getByRole("button", { name: "Update the crop" }).waitFor();
  assert.equal(await recorded(), before);
});

test("two crops seen: the admin picks one; nothing planted warns first", async () => {
  await report("two", "Wheat", "Clover");
  const { page } = await admin("/reports");
  await onTop(page, page.getByRole("button", { name: /^Palm parcel/ })).first().click();
  await page.getByRole("button", { name: "Approve" }).click();
  const which = page.getByRole("dialog", { name: "Two crops were seen. Which one is the parcel’s?" });
  assert.equal(await which.getByRole("button", { name: "Choose one" }).isDisabled(), true);
  await which.getByRole("radio", { name: "Clover" }).click();
  await which.getByRole("button", { name: "Change to Clover" }).click();
  await readable(page, /^The crop is now Clover\./);
  await report("empty", null);
  const again = (await admin("/reports")).page;
  await onTop(again, again.getByRole("button", { name: /^Palm parcel/ })).first().click();
  await again.getByRole("button", { name: "Approve" }).click();
  const warning = again.getByRole("dialog", { name: "Set this parcel to “No crop”?" });
  await warning.getByText(/results and alerts stop/).waitFor();
  await warning.getByRole("button", { name: "Set to “No crop”" }).click();
  await readable(again, /^The crop is now /);
  const boss = await login("admin.one");
  assert.equal((await boss.parcels()).find((p) => p.id === parcel.palm).crop, null);
});

test("every request is in one list, by state; one opens with what was sent, and can be changed or cancelled", async () => {
  const request = await newRequest("palm", 2);
  const { page } = await admin("/reports?part=requests");
  await page.getByRole("radio", { name: /^Waiting \d+$/ }).click();
  await onTop(page, page.getByRole("button", { name: /^Palm parcel/ })).first().click();
  await page.waitForURL(new RegExp(request.id));
  await readable(page, "You can change this until a report is sent.");
  await page.getByRole("button", { name: "More photos" }).click();
  await page.getByText("3", { exact: true }).filter({ visible: true }).first().waitFor();
  await page.waitForTimeout(800);
  assert.equal((await stateOf(request.id)).photos, 3);
  await page.getByRole("button", { name: "Cancel the request" }).click();
  await page.getByRole("dialog", { name: "Cancel this request?" }).getByRole("button", { name: "Cancel the request" }).click();
  await onTop(page, page.getByText("Cancelled", { exact: true })).first().waitFor();
  assert.equal((await stateOf(request.id)).state, "cancelled");
  // The inspector reads who cancelled it.
  const inspector = await app.phone();
  await inspector.logIn("inspector.one");
  await inspector.page.getByRole("tab").first().waitFor();
  await inspector.go(`/inspect/${request.id}`);
  await readable(inspector.page, "Cancelled by the Admin");
  await readable(inspector.page, /You don’t need to go there/);
});

test("a suggestion is accepted with an inspector and photos, or declined with a reason", async () => {
  const moderator = await login("moderator.one");
  const squares = await moderator.squares(parcel.canal);
  const suggest = (s, reason) => moderator.send("POST", "/suggestions", { parcel: parcel.canal, squares: [{ x: s.x, y: s.y }], reason });
  const word = Math.random().toString(36).slice(2, 8);
  const free = squares[Math.floor(Math.random() * squares.length)];
  const [yes, no] = [await suggest(free, `Yes ${word}`), await suggest(free, `No ${word}`)];
  const { page } = await admin("/reports?part=suggestions");
  const card = (text) => page.locator("div").filter({ hasText: text }).filter({ has: page.getByRole("button", { name: "Accept" }) }).last();
  await card(`No ${word}`).getByRole("button", { name: "Decline" }).click();
  const why = page.getByRole("dialog", { name: "Why not?" });
  assert.equal(await why.getByRole("button", { name: "Decline the suggestion" }).isDisabled(), true);
  await why.getByRole("textbox").fill("Visited last week");
  await why.getByRole("button", { name: "Decline the suggestion" }).click();
  await readable(page, "Suggestion declined");
  await page.getByText(`No ${word}`).waitFor({ state: "detached" });
  await card(`Yes ${word}`).getByRole("button", { name: "Accept" }).click();
  // The health of this parcel, with the square to visit ringed, and only until the answer.
  await readable(page, "You see the health only until you answer.");
  await page.getByTestId(`ring-${free.x}:${free.y}`).waitFor();
  await page.getByRole("button", { name: "Decline" }).waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/accept.png`, fullPage: true });
  await page.getByRole("radio", { name: /^Inspector 1/ }).click();
  await page.getByRole("button", { name: "Accept and ask for 1 report" }).click();
  await readable(page, /asked\.$/);
  const mine = (await moderator.send("GET", "/suggestions")).suggestions;
  assert.deepEqual([mine.find((s) => s.id === yes.id).state, mine.find((s) => s.id === no.id).answer], ["accepted", "Visited last week"]);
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
  for (const r of made) await (await login("admin.one")).cancelRequest(r.id);
});

test("from the dashboard, the admin asks for reports without choosing the inspector first", async () => {
  const { page } = await admin("/");
  const waiting = page.getByRole("button", { name: "Ask for reports" });
  await waiting.click();
  await readable(page, "Tap a parcel to choose its squares.");
  await onTop(page, page.getByTestId(`shape-${parcel.long}`)).click();
  await readable(page, "Tap every square to visit");
  const me = await login("inspector.one");
  const earlier = (await me.requests()).map((r) => r.id);
  await onTop(page, page.locator('polygon[fill="#17824F"]')).nth(45).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("radio", { name: /^Inspector 1/ }).click();
  await page.getByRole("button", { name: "Ask for 1 report" }).click();
  await readable(page, /asked\.$/);
  const made = (await me.requests()).filter((r) => !earlier.includes(r.id));
  assert.equal(made.length, 1);
  await (await login("admin.one")).cancelRequest(made[0].id);
});

test("the last changes are on the dashboard, and all of them in a list by person and farm", async () => {
  const boss = await login("admin.one");
  await boss.setActive(who["owner.new"], false);
  await boss.setActive(who["owner.new"], true);
  const { page } = await admin("/");
  await page.getByText("Last changes").waitFor();
  await page.getByRole("button", { name: "See all" }).click();
  await readable(page, "Today");
  await readable(page, "Person switched on");
  await page.getByRole("button", { name: /^Farm:/ }).click();
  await page.getByRole("radio", { name: "Hill Farm" }).click();
  await onTop(page, page.getByText("Person switched on")).first().waitFor({ state: "detached" });
});
