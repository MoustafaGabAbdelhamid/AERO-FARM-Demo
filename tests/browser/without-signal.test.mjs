// The Android app without internet. It runs here in a browser, with the connection to the backend cut.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { sql } from "../lib/copy-ours.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { login } from "../lib/server.mjs";
import { PASSWORD as MADE_UP } from "../made-up/data.mjs";

const PHOTO = fileURLToPath(new URL("../files/wheat.jpg", import.meta.url));
let app;
before(async () => {
  if (!process.env.PHONE_IS_BUILT) build({ asPhone: true });
  app = await open({ asPhone: true });
});
after(() => app?.close());

const PASSWORD = "their-own-choice";
async function phoneOf(username, { at, password = PASSWORD } = {}) {
  const phone = await app.phone({ at });
  await phone.logIn(username, password);
  await phone.page.getByRole("tab").first().waitFor();
  return phone;
}
const settle = (page) => page.waitForTimeout(900); // the saved copy is written a moment later

/** A farm with an inspector and a request, and the inspector's phone with everything loaded. */
async function visit({ squares = 1, photos = 1 } = {}) {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "healthy");
  const inspector = await farm.person("inspector", null);
  await farm.visit(inspector.id, farm.parcels[0], (await farm.squares(farm.parcels[0])).slice(10, 10 + squares), photos);
  const requests = await inspector.requests();
  const phone = await phoneOf(inspector.username, { at: requests[0].middle });
  await readable(phone.page, /places? to visit$/);
  return { farm, inspector, requests, phone, page: phone.page };
}
async function fill(page, photos = 1) {
  for (let n = 1; n <= photos; n++) {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: `Take photo ${n} of ${photos}` }).click();
    await (await chooser).setFiles(PHOTO);
    await page.getByRole("button", { name: `Remove photo ${n}` }).waitFor();
  }
}
async function crop(page, name = "Wheat") {
  await page.getByRole("button", { name: /Crop you see/ }).click();
  await page.getByRole("dialog").getByRole("radio", { name }).click();
}

test("an owner opens the app without internet, sees the farm and the date, and “I did it” is sent later", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  sql(`insert into public.farm_pictures (farm_id, day, south, west, north, east, image) select '${farm.id}', current_date, extensions.st_ymin(boundary) - 0.004, extensions.st_xmin(boundary) - 0.004, extensions.st_ymax(boundary) + 0.004, extensions.st_xmax(boundary) + 0.004, decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') from public.parcels where farm_id = '${farm.id}'`);
  const [owner] = farm.owners;
  const phone = await phoneOf(owner.username);
  const { page } = phone;
  await readable(page, "Your parcel needs you");
  await settle(page);
  assert.equal(await page.getByTestId("farm-picture").count(), 0); // the sharper pictures, while there is internet
  await phone.signal(false);
  await page.reload();
  await readable(page, "Your parcel needs you");
  await readable(page, /^No internet · saved \d+ \w+/);
  await page.getByTestId("farm-picture").waitFor(); // our own small picture under the parcel
  await page.getByRole("tab", { name: /Alerts/ }).click();
  await onTop(page, page.getByRole("button", { name: "I did it" })).click();
  await onTop(page, page.getByText("Waiting to send")).first().waitFor();
  assert.equal((await owner.alerts())[0].done, false);
  await page.reload(); // it survives closing the app
  await onTop(page, page.getByText("Waiting to send")).first().waitFor();
  await phone.signal(true);
  await page.getByText(/^No internet/).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await readable(page, "Everything is sent");
  assert.equal((await owner.alerts())[0].done, true);
});

test("a report is made without a signal, survives closing the app, and arrives once with its own time", async () => {
  const { farm, inspector, requests, phone, page } = await visit({ photos: 2 });
  await settle(page);
  await phone.signal(false);
  await phone.go(`/inspect/${requests[0].id}`); // never opened before
  await readable(page, "You are in the right square."); // the phone checks the place itself
  await fill(page, 2);
  await crop(page);
  await page.getByRole("textbox", { name: /Note/ }).fill("بدون شبكة");
  await page.getByRole("button", { name: "Send report" }).click();
  await readable(page, "Saved. It is sent when the signal is back");
  await settle(page);
  await page.reload();
  await phone.go("/");
  await readable(page, "Made, not sent yet");
  assert.equal((await inspector.reports()).length, 0);
  await phone.signal(true);
  await page.waitForTimeout(1200);
  await phone.go("/waiting");
  await page.getByRole("button", { name: "Send now" }).click();
  await readable(page, "Everything is sent");
  await readable(page, /^1 sent report stays here until/);
  const [report, ...more] = (await farm.admin.send("GET", "/reports")).reports.filter((r) => r.requestId === requests[0].id);
  assert.deepEqual([more.length, report.photoPaths.length, report.note], [0, 2, "بدون شبكة"]);
  assert.ok(Date.parse(report.receivedAt) - Date.parse(report.photoDate) > 1000);
  // After the server's nightly backup the phone needs it no longer.
  sql("insert into upkeep.backups (made_at, bytes) values (now(), 1)");
  await page.reload();
  await page.getByText(/sent report stays here/).waitFor({ state: "detached" });
});

test("a half-made report is kept as a draft, marked in the list, and thrown away only after a question", async () => {
  const { requests, phone, page } = await visit({ photos: 2 });
  await phone.go(`/inspect/${requests[0].id}`);
  await readable(page, "You are in the right square.");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Take photo 1 of 2" }).click();
  await (await chooser).setFiles(PHOTO);
  await page.getByRole("button", { name: "Remove photo 1" }).waitFor();
  await settle(page);
  await phone.go("/");
  await readable(page, "Draft, 1 of 2 photos");
  await phone.go("/account");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("dialog", { name: "Throw away 1 draft and log out?" }).getByRole("button", { name: "Finish the report" }).click();
  await phone.go(`/inspect/${requests[0].id}`);
  await page.getByRole("button", { name: "Remove photo 1" }).waitFor();
  await page.getByRole("button", { name: "Throw away" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Throw away" }).click();
  await page.getByRole("button", { name: "Take photo 1 of 2" }).waitFor();
  await settle(page);
  await phone.go("/");
  await readable(page, "New request");
});

test("nobody logs out while something is unsent; after logging out nothing is left on the phone", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  const phone = await phoneOf(farm.owners[0].username);
  const { page } = phone;
  await settle(page);
  await phone.signal(false);
  await phone.go("/alerts");
  await onTop(page, page.getByRole("button", { name: "I did it" })).click();
  await phone.go("/account");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("dialog", { name: "You can’t log out yet" }).getByRole("button", { name: "See what is waiting" }).click();
  await readable(page, /^“I did it” on /);
  const kept = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("aerofarm.safe")));
  assert.ok((await kept()).length > 3);
  assert.doesNotMatch(JSON.stringify(await kept()), /not_healthy|water|أرض/); // encrypted
  await phone.signal(true);
  await page.getByRole("button", { name: "Send now" }).click();
  await readable(page, "Everything is sent");
  await phone.go("/account");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Log out" }).click();
  await readable(page, "Username");
  assert.deepEqual(await kept(), []);
});

test("when two admins change the same crop, the second one chooses; other changes on the parcel are kept", async () => {
  const farm = await farmOfItsOwn();
  const boss = farm.admin;
  const crops = Object.fromEntries((await boss.crops()).map((c) => [c.name, c.id]));
  const phone = await phoneOf("admin.one", { password: MADE_UP });
  const { page } = phone;
  await phone.go(`/admin/parcel?id=${farm.parcels[0]}`);
  await page.getByRole("button", { name: "Recorded crop: Wheat" }).waitFor();
  await settle(page);
  await phone.signal(false);
  await page.getByRole("button", { name: "Recorded crop: Wheat" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Onion" }).click();
  await page.getByRole("textbox", { name: "Parcel name" }).fill("أرض جديدة");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await readable(page, /^Saved on this phone/);
  await boss.changeCrop(farm.parcels[0], crops.Potato);
  await phone.signal(true);
  await phone.go("/waiting");
  await page.getByRole("button", { name: "Send now" }).click();
  await readable(page, "Someone else changed this too. Which one is right?");
  const parcel = async () => (await boss.parcels()).find((p) => p.id === farm.parcels[0]);
  assert.deepEqual([(await parcel()).crop, (await parcel()).name], ["Potato", "أرض جديدة"]);
  await page.getByRole("radio", { name: /^Onion/ }).click();
  await page.getByRole("button", { name: "Use Onion" }).click();
  await readable(page, "Everything is sent");
  assert.equal((await parcel()).crop, "Onion");
});

test("what can't wait says that it needs the internet", async () => {
  const farm = await farmOfItsOwn();
  const phone = await phoneOf("admin.one", { password: MADE_UP });
  const { page } = phone;
  await phone.go(`/admin/farm?id=${farm.id}`);
  await page.getByRole("button", { name: "Archive this farm" }).waitFor();
  await phone.signal(false);
  await page.getByRole("button", { name: "Archive this farm" }).click();
  await page.getByText(/That didn't work|This needs the internet/).first().waitFor();
  assert.equal((await farm.admin.send("GET", `/admin/farms/${farm.id}/archive`)).archivedAt, null);
});

test("after 30 days without contact the phone locks itself, and unsent work stays safe", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  const phone = await phoneOf(farm.owners[0].username);
  const { page } = phone;
  await settle(page);
  await phone.signal(false);
  await phone.go("/alerts");
  await onTop(page, page.getByRole("button", { name: "I did it" })).click();
  await settle(page);
  await page.clock.install({ time: Date.now() + 31 * 86_400_000 });
  await page.reload();
  await page.clock.runFor(8000);
  await readable(page, "Connect to the internet to go on");
  await page.getByText("1 unsent change is safe").waitFor();
});

test("a switched-off inspector's unsent report is taken once, marked, and then the saved farms leave the phone", async () => {
  const { farm, inspector, requests, phone, page } = await visit();
  await phone.go(`/inspect/${requests[0].id}`);
  await readable(page, "You are in the right square.");
  await settle(page);
  await phone.signal(false);
  await fill(page);
  await crop(page);
  await page.getByRole("button", { name: "Send report" }).click();
  await readable(page, "Saved. It is sent when the signal is back");
  await settle(page);
  await farm.admin.setActive(inspector.id, false);
  await phone.signal(true);
  await phone.go("/");
  await readable(page, /switched off/i);
  await page.waitForTimeout(3000);
  const report = (await farm.admin.send("GET", "/reports")).reports.find((r) => r.requestId === requests[0].id);
  assert.equal(report.afterSwitchingOff, true);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("fields")).length), 0);
  const admin = await phoneOf("admin.one", { password: MADE_UP });
  await admin.go(`/admin/report/${report.id}`);
  await admin.page.getByText("From a switched-off person").waitFor();
});

test("a request cancelled while the inspector was away: the report still arrives, marked", async () => {
  const { farm, requests, phone, page } = await visit();
  await phone.go(`/inspect/${requests[0].id}`);
  await readable(page, "You are in the right square.");
  await settle(page);
  await phone.signal(false);
  await fill(page);
  await crop(page);
  await page.getByRole("button", { name: "Send report" }).click();
  await readable(page, "Saved. It is sent when the signal is back");
  await farm.admin.cancelRequest(requests[0].id);
  await phone.signal(true);
  await phone.go("/waiting");
  await page.getByRole("button", { name: "Send now" }).click();
  await readable(page, "Everything is sent");
  const report = (await farm.admin.send("GET", "/reports")).reports.find((r) => r.requestId === requests[0].id);
  assert.equal(report.afterCancelling, true);
  assert.equal((await login("admin.one")).constructor, Object);
});

test("the admin's phone keeps no squares and no weeks of a parcel", async () => {
  const farm = await farmOfItsOwn();
  farm.picture(daysAgo(2), "not_healthy");
  const phone = await phoneOf("admin.one", { password: MADE_UP });
  const kept = () => phone.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("aerofarm.safe.copy.")));
  await phone.page.waitForFunction(() => Object.keys(localStorage).some((k) => k.includes('"admin","parcels"')));
  await settle(phone.page);
  assert.deepEqual((await kept()).filter((k) => /squares|history|suggestionHealth/.test(k)), []);
});
