// The website in a window as wide as a computer's: the side menu, tables, and a map that can be moved.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { farm, parcel } from "../lib/names.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function computer(username, path, options) {
  const window = await app.phone({ width: 1360, height: 860, ...options });
  await window.logIn(username);
  await window.page.getByRole("navigation", { name: options?.language === "ar" ? "القائمة" : "Menu" }).waitFor();
  if (path) await window.go(path);
  return window;
}
const menu = (page) => page.getByRole("navigation", { name: "Menu" });

test("every role has its places in the side menu, with the numbers; a narrow window has the phone's menu", async () => {
  const places = {
    "owner.one": ["My farm", /^Alerts/],
    "moderator.one": ["Dashboard", "Farms", "Suggestions"],
    "inspector.one": [/^Reports, \d+$/, "Map"],
    "admin.one": ["Dashboard", /^Reports to check/, /^Suggestions/, "All requests", "Farms", "People", "Sensor boxes", "Activity"],
  };
  for (const [who, names] of Object.entries(places)) {
    const { page, close } = await computer(who);
    const links = menu(page).getByRole("link");
    assert.equal(await links.count(), names.length, who);
    for (const name of names) await menu(page).getByRole("link", { name }).waitFor();
    assert.equal(await page.getByRole("tab").filter({ visible: true }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("tab").first().waitFor();
    assert.equal(await menu(page).count(), 0);
    await close();
  }
});

test("the menu shows where you are, works with the keyboard, and stands on the right in Arabic", async () => {
  const { page } = await computer("admin.one");
  assert.equal(await menu(page).locator("[aria-current=page]").getAttribute("aria-label"), "Dashboard");
  await menu(page).getByRole("link", { name: "People" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/people$/);
  assert.equal(await menu(page).locator("[aria-current=page]").getAttribute("aria-label"), "People");
  await page.reload();
  await readable(page, /people$/);
  const arabic = await computer("admin.one", null, { language: "ar" });
  assert.ok((await arabic.page.getByRole("navigation", { name: "القائمة" }).boundingBox()).x > 1000);
});

test("the bar on top names the page, changes language and look, and has Account and Log out under the name", async () => {
  const { page } = await computer("owner.one");
  const bar = onTop(page, page.getByRole("banner"));
  await bar.getByRole("heading", { name: "My farm" }).waitFor();
  await bar.getByRole("button", { name: "Dark look" }).click();
  await bar.getByRole("button", { name: "Light look" }).click();
  await bar.getByRole("button", { name: "العربية" }).click();
  await page.getByRole("navigation", { name: "القائمة" }).waitFor();
  await bar.getByRole("button", { name: "English" }).click();
  await menu(page).waitFor();
  const me = bar.getByRole("button", { name: /owner\.one/ });
  await me.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Account", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Account", exact: true }).waitFor({ state: "detached" });
  await me.click();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.waitForURL(/\/account$/);
  await bar.getByRole("heading", { name: "Account" }).waitFor();
  await me.click();
  await page.getByRole("button", { name: "Log out" }).last().click();
  await readable(page, "Log out?");
});

test("tables sort by a column, both ways, and a row opens with the keyboard", async () => {
  const { page } = await computer("admin.one", "/people");
  const names = async () => (await page.getByRole("row").evaluateAll((rows) => rows.slice(1).map((r) => r.getAttribute("aria-label")))).filter(Boolean);
  await page.getByRole("button", { name: "Sort by Username" }).click();
  const up = await names();
  await page.getByRole("button", { name: "Sort by Username, the other way round" }).click();
  assert.deepEqual(await names(), [...up].reverse());
  await page.getByRole("row", { name: "Farm Owner 2" }).focus();
  await page.keyboard.press("Enter");
  await readable(page, "owner.two");
});

test("the people list shows who never logged in, who sees nothing and who is switched off", async () => {
  const { page } = await computer("admin.one", "/people");
  await page.getByRole("radio", { name: /^No parcels/ }).click();
  await page.getByRole("row", { name: "Farm Owner 3" }).waitFor();
  await page.getByRole("row", { name: "Farm Owner 1", exact: true }).waitFor({ state: "detached" });
  await page.getByRole("radio", { name: /^Switched off/ }).click();
  await page.getByRole("row", { name: "Farm Owner 4" }).waitFor();
});

test("a moderator's farm: a row marks the parcel on the map, a parcel on the map marks the row", async () => {
  const { page } = await computer("moderator.one", `/farm?id=${farm.green}`);
  const row = (name) => page.getByRole("row", { name });
  await row("Long parcel").click();
  assert.equal(await row("Long parcel").getAttribute("aria-selected"), "true");
  assert.equal(await page.getByTestId(`shape-${parcel.long}`).getAttribute("stroke-width"), "5");
  await page.getByTestId(`shape-${parcel.palm}`).click();
  assert.equal(await row("Palm parcel").getAttribute("aria-selected"), "true");
  await page.getByRole("radio", { name: /^Got worse/ }).click();
  await row("Palm parcel").waitFor({ state: "detached" });
  await row("Canal parcel").getByRole("link").click();
  await page.waitForURL(new RegExp(parcel.canal));
});

test("the map can be dragged, zoomed and moved with keys; a drag is not a tap", async () => {
  const { page } = await computer("moderator.one", `/field/${parcel.canal}`);
  const map = onTop(page, page.getByRole("application"));
  const first = page.locator("polygon").first();
  await first.waitFor();
  const box = await map.boundingBox();
  const at = async () => (await first.boundingBox()).x;
  const size = async () => (await first.boundingBox()).width;
  const [x0, w0] = [await at(), await size()];
  await page.mouse.move(box.x + 300, box.y + 400);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 400, { steps: 6 });
  await page.mouse.up();
  assert.ok(Math.abs((await at()) - x0 - 120) < 3);
  assert.equal(await page.getByText("This square").count(), 0);
  await page.getByRole("button", { name: "Zoom in" }).click();
  assert.ok((await size()) > w0 * 1.8);
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(100);
  assert.ok(Math.abs((await size()) - w0) < 1);
  const before = await at();
  await map.focus();
  await page.keyboard.press("ArrowRight");
  assert.ok((await at()) < before - 60);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await onTop(page, page.getByRole("button", { name: "Close", exact: true })).waitFor(); // a tap still opens the square
});

test("a farm owner's page on a computer: a large map with squares, each parcel with what to do, and no scores", async () => {
  const { page } = await computer("owner.one");
  await readable(page, /^Green Farm · Picture of /);
  const canal = page.getByRole("group", { name: "Canal parcel" });
  await canal.getByText(/^Plants are/).waitFor();
  await page.getByRole("group", { name: "Long parcel" }).getByText("Nothing to do now.").waitFor();
  await page.locator("path[fill='#9E1B1B']").first().waitFor(); // the very dry squares
  assert.doesNotMatch(await page.locator("body").innerText(), /Score|Next week/);
  // "I did it" here, and back.
  await canal.getByRole("button", { name: "I did it" }).click();
  await canal.getByRole("button", { name: "I did it" }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Undo" }).click();
  await canal.getByRole("button", { name: "I did it" }).waitFor();
  await canal.getByRole("link").click();
  await page.waitForURL(new RegExp(`/field/${parcel.canal}`));
});

test("the moderator's dashboard: numbers, a map of the farms, ten weeks, and every parcel, worst first", async () => {
  const { page } = await computer("moderator.one");
  const table = page.getByRole("region", { name: "All parcels, worst first" });
  await table.getByRole("row", { name: "Canal parcel" }).waitFor();
  const parcels = await page.getByRole("radio", { name: /^All \d+$/ }).getAttribute("aria-label").catch(() => null);
  const all = Number((parcels ?? (await page.getByRole("radio", { name: /^All \d+$/ }).innerText())).match(/\d+/)[0]);
  assert.equal((await table.getByRole("row").count()) - 1, all);
  // The card, the title and the filter say the same number.
  const bad = Number((await page.getByLabel(/^Not Healthy: \d+\./).getAttribute("aria-label")).match(/\d+/)[0]);
  await page.getByRole("heading", { name: new RegExp(`^${bad} parcels? (is|are) not healthy$`) }).waitFor();
  await table.getByRole("radio", { name: `Not healthy ${bad}` }).click();
  assert.equal((await table.getByRole("row").count()) - 1, bad);
  await table.getByRole("radio", { name: /^All \d+$/ }).click();
  await table.getByRole("button", { name: /^Farm:/ }).click();
  await page.getByRole("radio", { name: "Hill Farm" }).click();
  await table.getByRole("row", { name: "Canal parcel" }).waitFor({ state: "detached" });
  // The chart's bars say their numbers, and the map goes from farms to parcels.
  assert.ok((await page.getByRole("button", { name: /^Week of .+: \d+ not healthy, \d+ healthy/ }).count()) >= 2);
  const where = page.getByRole("region", { name: "Not healthy parcels on each farm" });
  await where.getByRole("button", { name: /^Green Farm:/ }).press("Enter");
  await where.getByTestId(`shape-${parcel.canal}`).waitFor();
  // Only the parcels the table shows go to the file, each with its farm.
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to Excel" }).click();
  const parts = [];
  for await (const p of await (await waiting).createReadStream()) parts.push(p);
  const lines = Buffer.concat(parts).toString("utf8").trim().split("\r\n");
  assert.equal(lines.length - 1, (await table.getByRole("row").count()) - 1);
  assert.ok(lines.slice(1).every((l) => l.includes('"Hill Farm"')));
  await menu(page).getByRole("link", { name: "Farms" }).click();
  await page.waitForURL(/\/farms$/);
  await onTop(page, page.getByRole("button", { name: /Green Farm/ })).waitFor();
});

test("the farm's table goes to a file that Excel can read, in Arabic too, without phone numbers", async () => {
  const { page } = await computer("moderator.one", `/farm?id=${farm.green}`, { language: "ar" });
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "تصدير إلى Excel" }).click();
  const file = await waiting;
  assert.match(file.suggestedFilename(), /^Green-Farm\.csv$/);
  const parts = [];
  for await (const p of await file.createReadStream()) parts.push(p);
  const text = Buffer.concat(parts).toString("utf8");
  assert.equal(text.charCodeAt(0), 0xfeff);
  assert.match(text, /"أرض الترعة","قمح","4\.1","غير سليم"/);
  assert.equal(text.trim().split("\r\n").length, 6);
  assert.doesNotMatch(text, /010/);
});

test("an inspector on a computer reads the requests, and that reports are made on the phone", async () => {
  const { page } = await computer("inspector.one");
  await readable(page, "Reports are made on the phone");
  await page.getByRole("row", { name: "Canal parcel" }).first().click();
  await page.getByRole("button", { name: "Open the request" }).click();
  await page.waitForURL(/\/inspect\//);
  await onTop(page, page.getByText("Reports are made on the phone")).waitFor();
  assert.equal(await page.getByRole("button", { name: /Take photo|Send report/ }).count(), 0);
});

test("when the internet is gone, a line says that nothing can be saved", async () => {
  const { page } = await computer("owner.one");
  await readable(page, "1 of 2 parcels needs you");
  await page.context().setOffline(true);
  await readable(page, "No internet. The web app can’t save changes until it is back.");
  await page.context().setOffline(false);
  await page.getByText(/^No internet\. The web app/).waitFor({ state: "detached" });
});

test("a page whose code can't be loaded says so, and comes by itself when the internet is back", async () => {
  const { page } = await computer("moderator.one");
  await readable(page, /parcels? (is|are) not healthy$/);
  await page.context().setOffline(true);
  await menu(page).getByRole("link", { name: "Suggestions" }).click();
  await page.getByText(/^(This page needs the internet|No internet\. The web app)/).first().waitFor();
  await page.context().setOffline(false);
  await readable(page, /for the Admin$/);
});

test("the admin's farms, people, sensor boxes and activity: what is missing, who is what, and rows that open", async () => {
  const { page } = await computer("admin.one", "/farms");
  await page.getByRole("row", { name: "Hill Farm" }).getByText("1 without owner").waitFor();
  await page.getByRole("region", { name: "Where they are" }).waitFor();
  await menu(page).getByRole("link", { name: "People" }).click();
  await readable(page, "Admins and switched off people are not counted");
  await page.getByRole("radio", { name: /^Inspectors/ }).click();
  await page.getByRole("row", { name: "Inspector 2" }).waitFor();
  await page.getByRole("row", { name: "Farm Owner 1", exact: true }).waitFor({ state: "detached" });
  await menu(page).getByRole("link", { name: "Sensor boxes" }).click();
  await page.getByRole("button", { name: "Sort by Last reading" }).click();
  await page.getByRole("row", { name: "Garden Box 1" }).click();
  await page.getByRole("dialog", { name: "Garden Box 1" }).waitFor();
  await page.waitForFunction(() => !!document.activeElement.closest('[aria-modal="true"]')); // Escape works once the window is in
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Garden Box 1" }).waitFor({ state: "detached" });
  await menu(page).getByRole("link", { name: "Activity" }).click();
  await page.getByRole("button", { name: "Sort by When" }).click();
});

test("the moderator's farm, parcel and suggestions pages: the same facts, laid out for a computer", async () => {
  const { page, go } = await computer("moderator.one", `/farm?id=${farm.green}`);
  await page.getByRole("heading", { name: /^\d+ parcels? (is|are) not healthy$/ }).waitFor();
  await readable(page, /^5 parcels, 17\.\d feddan$/);
  await go(`/field/${parcel.south}`);
  await page.getByRole("heading", { name: "South parcel" }).last().waitFor(); // the bar on top has the name too
  await page.getByRole("button", { name: "Suggest a visit" }).waitFor();
  await page.getByRole("heading", { name: "What comes next" }).waitFor();
  await page.getByRole("heading", { name: "Measures, out of 100" }).waitFor();
  await menu(page).getByRole("link", { name: "Suggestions" }).click();
  await page.getByRole("button", { name: "Sort by Sent" }).waitFor();
  await page.getByRole("radio", { name: /^Accepted/ }).click();
  await page.getByRole("row").nth(1).click();
  await page.waitForURL(/\/field\//);
});
