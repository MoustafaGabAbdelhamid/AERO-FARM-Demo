import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { parcel, who } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

const PHOTO = fileURLToPath(new URL("../files/onion.jpg", import.meta.url));
let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function inspector(at, options) {
  const phone = await app.phone({ at, ...options });
  await phone.logIn("inspector.one");
  await phone.page.getByRole("tab").first().waitFor();
  return phone;
}
const request = async (p, state) => (await (await login("inspector.one")).requests()).find((r) => r.parcel === parcel[p] && (!state || r.state === state));

/** A new request for inspector.one, on a square of its own. */
async function ask(p, photos) {
  const admin = await login("admin.one");
  const me = await login("inspector.one");
  const earlier = (await me.requests()).map((r) => r.id);
  const squares = await admin.squares(parcel[p]);
  const s = squares[Math.floor(Math.random() * squares.length)];
  await admin.askForReports(who["inspector.one"], [{ parcel: parcel[p], x: s.x, y: s.y, photos }]);
  return (await me.requests()).find((r) => !earlier.includes(r.id));
}

test("the list has what to do first, and what was sent below", async () => {
  const { page } = await inspector();
  await readable(page, /places? to visit$/);
  await readable(page, "To do");
  const text = await page.locator("body").innerText();
  const place = (words) => text.indexOf(words);
  assert.ok(place("Rejected: redo it") > place("To do"));
  assert.ok(place("Rejected: redo it") < place("New request"));
  assert.ok(place("Sent") > place("New request"));
  assert.ok(place("Approved") > place("Sent"));
});

test("an inspector reads no result of the model and no recorded crop", async () => {
  const phone = await inspector();
  const all = [];
  for (const path of ["/", "/map", `/inspect/${(await request("house", "rejected")).id}`]) {
    await phone.go(path);
    await onTop(phone.page, phone.page.getByText("House parcel")).first().waitFor();
    all.push(await phone.page.locator("body").innerText());
  }
  assert.doesNotMatch(all.join("\n"), /Healthy|Transition|Wheat|Sugar beet|\d ?%/);
});

test("the map shows the requested squares, and a tap on a parcel opens its request", async () => {
  const { page } = await inspector();
  await page.getByRole("tab", { name: "Map" }).click();
  await readable(page, "House parcel");
  assert.ok((await page.locator('[data-testid^="square-"]').count()) >= 3);
  await onTop(page, page.getByText("House parcel")).first().click();
  await readable(page, "The Admin asks you to redo it");
});

test("far away, the steps after the first are locked and say why", async () => {
  const { id, middle } = await request("canal", "waiting");
  const phone = await inspector([middle[0] + 0.002, middle[1]]);
  await phone.go(`/inspect/${id}`);
  await readable(phone.page, /^You are 2\d\d m from the blue square/);
  await readable(phone.page, "The camera opens when you are at the right place.");
  assert.equal(await phone.page.getByRole("button", { name: /Take photo/ }).count(), 0);
});

test("without a location signal the search ends, with advice and a way to try again", async () => {
  const { id, middle } = await request("canal", "waiting");
  const phone = await inspector(middle);
  await phone.page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = () => {}; // never answers
  });
  await phone.go(`/inspect/${id}`);
  await readable(phone.page, "Finding your location…");
  await phone.page.getByText(/^Your location couldn't be found/).waitFor({ timeout: 25_000 });
  await phone.page.getByRole("button", { name: "Check again" }).waitFor();
});

test("a rejected request shows the admin's reason first", async () => {
  const { id, middle, reason } = await request("house", "rejected");
  const phone = await inspector(middle);
  await phone.go(`/inspect/${id}`);
  await readable(phone.page, "The Admin asks you to redo it");
  assert.ok(reason);
});

test("the whole visit: right place, photos, crop from big buttons, sent", async () => {
  const { id, middle } = await ask("palm", 2);
  const phone = await inspector(middle);
  const { page } = phone;
  await phone.go(`/inspect/${id}`);
  await readable(page, "You are in the right square.");
  for (const n of [1, 2]) {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: `Take photo ${n} of 2` }).click();
    await (await chooser).setFiles(PHOTO);
    await page.getByRole("button", { name: `Remove photo ${n}` }).waitFor();
  }
  const send = page.getByRole("button", { name: "Send report" });
  assert.equal(await send.isDisabled(), true);
  await page.getByRole("button", { name: /Crop you see/ }).click();
  const sheet = page.getByRole("dialog", { name: "Which crop do you see?" });
  await sheet.getByRole("radio", { name: "Onion" }).click();
  await sheet.waitFor({ state: "hidden" });
  await page.getByRole("textbox", { name: /Note/ }).fill("Healthy plants");
  await send.click();
  await readable(page, "Report sent");
  const report = (await (await login("inspector.one")).reports()).find((r) => r.request === id);
  assert.equal(report.photos.length, 2);
  assert.equal(report.note, "Healthy plants");
  await page.getByRole("button", { name: "Back to the list" }).click();
  await readable(page, /places? to visit$/);
});
