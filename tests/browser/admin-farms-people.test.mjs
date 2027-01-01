import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { farm, parcel } from "../lib/names.mjs";
import { login, Refused } from "../lib/server.mjs";

const unique = () => Math.random().toString(36).slice(2, 8);

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function admin(path, options) {
  const phone = await app.phone(options);
  await phone.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await phone.logIn("admin.one");
  await phone.page.getByRole("tab").first().waitFor();
  if (path) await phone.go(path);
  return phone;
}
const press = (page, name) => onTop(page, page.getByRole("button", { name })).first().click();

/** A KML file with two parcels in the empty desert. */
const square = (name, x, extra = "") =>
  `<Placemark><name>${name}</name>${extra}<Polygon><outerBoundaryIs><LinearRing><coordinates>${[[x, 0], [x + 0.001, 0], [x + 0.001, 0.001], [x, 0.001], [x, 0]].map(([lng, lat]) => `${29.1 + lng},${22.9 + lat},0`).join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const kml = `<?xml version="1.0"?><kml><Document><name>x</name>${square("أرض ١", 0, "<description>wheat</description>")}${square("أرض ٢", 0.0015)}</Document></kml>`;

test("a farm is added in three steps, each says which one it is", async () => {
  const name = `مزرعة ${unique()}`;
  const { page } = await admin("/farms");
  await press(page, "Add a farm");
  await readable(page, "Step 1 of 3");
  const next = page.getByRole("button", { name: "Next: check the borders" });
  assert.equal(await next.isDisabled(), true);
  const chooser = page.waitForEvent("filechooser");
  await press(page, "Choose a KML file");
  await (await chooser).setFiles({ name: "farm.kml", mimeType: "application/vnd.google-earth.kml+xml", buffer: Buffer.from(kml) });
  await readable(page, "Found 2 parcels in farm.kml");
  await page.getByRole("textbox", { name: "Farm name" }).fill(name);
  await press(page, /^Governorate/);
  await page.getByRole("dialog").getByRole("radio", { name: "Giza" }).click();
  await next.click();
  await readable(page, "Step 2 of 3");
  assert.equal(await onTop(page, page.locator('[data-testid^="shape-"]')).count(), 2);
  await press(page, "Next: names and crops");
  await readable(page, "Step 3 of 3");
  const save = page.getByRole("button", { name: "Save the farm" });
  assert.equal(await save.isDisabled(), true); // the second parcel has no crop yet
  await onTop(page, page.getByRole("button", { name: "Crop: Wheat" })).waitFor(); // from the file
  await press(page, "Crop: Choose the crop");
  await page.getByRole("dialog").getByRole("radio", { name: "Onion" }).click();
  await save.click();
  await readable(page, "Farm saved");
  await page.getByRole("button", { name: "OK" }).click();
  await onTop(page, page.getByRole("button", { name: /Giza · 2 parcels/ })).first().waitFor();
  // Archiving asks first, says what it means, and can be undone. Nothing can be deleted.
  await onTop(page, page.getByRole("button", { name: /Giza · 2 parcels/ })).first().click();
  await page.getByText("Waits for its first picture").first().waitFor();
  assert.equal(await page.getByRole("button", { name: /delete/i }).count(), 0);
  await press(page, "Archive this farm");
  const question = page.getByRole("dialog", { name: /^Archive / });
  await question.getByText(/0 reports are kept|It has no reports/).waitFor();
  await question.getByRole("button", { name: "Archive the farm" }).click();
  await readable(page, "Farm archived");
  await page.getByText("Archived farms").waitFor();
  await page.getByRole("button", { name: /Giza · 2 parcels/ }).waitFor({ state: "detached" });
  await onTop(page, page.getByRole("button", { name: /Archived \d+/ })).first().click();
  await press(page, "Bring the farm back");
  await onTop(page, page.getByRole("button", { name: "Archive this farm" })).first().waitFor();
});

test("a parcel's crop is changed on its own page, and nothing about its health is shown", async () => {
  const { page } = await admin(`/admin/farm?id=${farm.green}`);
  await readable(page, "Green Farm");
  await onTop(page, page.getByRole("button", { name: /^South parcel/ })).click();
  await onTop(page, page.getByRole("button", { name: "Recorded crop: Onion" })).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Maize" }).click();
  await press(page, "Save");
  await onTop(page, page.getByRole("button", { name: /^South parcel ?Maize/ })).waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /Healthy|Transition/);
  const boss = await login("admin.one");
  await boss.changeCrop(parcel.south, (await boss.crops()).find((c) => c.name === "Onion").id);
});

test("a shape that is too small is named and left out before saving", async () => {
  const { page } = await admin("/admin/import");
  const chooser = page.waitForEvent("filechooser");
  await press(page, "Choose a KML file");
  const pump = square("غرفة الطلمبة", 0.003).replace(/<coordinates>.*<\/coordinates>/, "<coordinates>29.103,22.9,0 29.10302,22.9,0 29.10302,22.90002,0 29.103,22.90002,0 29.103,22.9,0</coordinates>");
  await (await chooser).setFiles({ name: "farm.kml", mimeType: "application/vnd.google-earth.kml+xml", buffer: Buffer.from(kml.replace("</Document>", `${pump}</Document>`)) });
  await page.getByRole("textbox", { name: "Farm name" }).fill(`مزرعة ${unique()}`);
  await press(page, /^Governorate/);
  await page.getByRole("dialog").getByRole("radio", { name: "Giza" }).click();
  await press(page, "Next: check the borders");
  await readable(page, "1 shape can’t be added");
  await page.getByText(/is too small: no 10 × 10 m square fits in it/).waitFor();
  assert.equal(await onTop(page, page.locator('[data-testid^="shape-"]')).count(), 2);
});

test("a new person: the login is shown once with Copy buttons, then they get parcels", async () => {
  const username = `made.${unique()}`;
  const { page } = await admin("/people");
  await press(page, "Add a person");
  await page.getByRole("textbox", { name: "Full name" }).fill("Test Person");
  assert.equal(await page.getByRole("textbox", { name: "Username" }).inputValue(), "test.person"); // a suggestion
  await page.getByRole("textbox", { name: "Username" }).fill("owner.one");
  await press(page, "Make the login");
  await readable(page, "This username is already used. Pick another.");
  await page.getByRole("textbox", { name: "Username" }).fill(username);
  await press(page, "Make the login");
  await readable(page, "Login ready for Test Person");
  await readable(page, username);
  await press(page, "Copy Password");
  await readable(page, "Password · Copied");
  const password = await page.evaluate(() => navigator.clipboard.readText());
  const me = await login(username, password);
  await me.choosePassword("their-own-choice");
  assert.equal((await me.me()).username, username);

  await press(page, "Give parcels");
  await readable(page, "No parcels yet.");
  await press(page, "Give parcels");
  await press(page, /^Farm:/);
  await page.getByRole("radio", { name: "Green Farm" }).click();
  await page.getByRole("checkbox", { name: "Long parcel" }).click();
  await press(page, "Give it to both"); // it has an owner already
  await page.waitForURL(/\/admin\/person\//);
  await onTop(page, page.getByText("Long parcel")).waitFor();
  assert.equal((await me.parcels()).length, 1);

  // A new password appears in a window on top of this page. A tap beside it doesn't lose it.
  await press(page, "Make a new password");
  await page.getByRole("dialog", { name: "Make a new password" }).getByRole("button", { name: "Make a new password" }).click();
  const secret = page.getByRole("dialog", { name: "New password for Test Person" });
  await secret.waitFor();
  await page.mouse.click(10, 10);
  await page.keyboard.press("Escape");
  await secret.getByRole("button", { name: "Copy Password" }).click();
  await secret.getByText("Password · Copied").waitFor();
  const second = await page.evaluate(() => navigator.clipboard.readText());
  assert.notEqual(second, password);
  await assert.rejects(me.parcels(), Refused); // logged out at once
  const again = await login(username, second);
  await again.choosePassword("their-own-choice");
  assert.equal((await again.parcels()).length, 1);
  await secret.getByRole("button", { name: "I've written it down" }).click();
  await secret.waitFor({ state: "hidden" });

  // Off, after one question. There is no way to delete a person.
  await page.getByRole("switch", { name: "Can use the app" }).click();
  await page.getByRole("dialog", { name: "Switch off Test Person?" }).getByRole("button", { name: "Switch off" }).click();
  await page.getByText(/^Switched off:/).waitFor();
  assert.deepEqual(await again.parcels(), []);
  assert.equal(await page.getByRole("button", { name: /delete/i }).count(), 0);
});

test("a sensor box: its key once, off, and never deleted", async () => {
  const name = `Box ${unique()}`;
  const { page } = await admin("/admin/sensors");
  await press(page, "Add a sensor box");
  const add = page.getByRole("dialog", { name: "Add a sensor box" });
  await add.getByRole("textbox", { name: "Box name" }).fill(name);
  await add.getByRole("button", { name: /^Farm:/ }).click();
  await page.getByRole("radio", { name: "Green Farm" }).click();
  await add.getByRole("button", { name: /^Parcel:/ }).click();
  await page.getByRole("radio", { name: "Canal parcel" }).click();
  await add.getByRole("button", { name: "Make key" }).click();
  const secret = page.getByRole("dialog", { name: `Key for ${name}` });
  await secret.getByRole("button", { name: "Copy Key" }).click();
  await secret.getByText("Key · Copied").waitFor();
  await secret.getByRole("button", { name: "I've written it down" }).click();
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  const box = page.getByRole("dialog", { name });
  await box.getByRole("switch", { name: "Box is on" }).click();
  await page.getByText("Switched off").waitFor();
  assert.equal(await page.getByRole("button", { name: /delete/i }).count(), 0);
});

test("a farm's page says who can see it, marks parcels without an owner, and gives back the original file", async () => {
  const { page } = await admin(`/admin/farm?id=${farm.green}`);
  await page.getByText("Who can see this farm").waitFor();
  await page.getByText("No farm owner yet").first().waitFor();
  await page.getByRole("button", { name: /^Moderator 1/ }).click();
  await readable(page, "moderator.one");
  const boss = await login("admin.one");
  const made = await boss.addFarm({ name: `مزرعة ${unique()}`, governorate: 1, kml, parcels: [{ name: "أرض", crop_id: null, geometry: { type: "Polygon", coordinates: [[[29.6, 22.3], [29.601, 22.3], [29.601, 22.301], [29.6, 22.301], [29.6, 22.3]]] } }] });
  const own = await admin(`/admin/farm?id=${made}`);
  const download = own.page.waitForEvent("download");
  await own.page.getByRole("button", { name: /^Download the original KML/ }).click();
  const chunks = [];
  for await (const c of await (await download).createReadStream()) chunks.push(c);
  assert.equal(Buffer.concat(chunks).toString("utf8"), kml);
});

test("the people card says how many of each role, and the People page has the same total", async () => {
  const people = await (await login("admin.one")).people();
  const managed = people.filter((p) => p.role !== "admin" && p.active);
  const of = (role) => managed.filter((p) => p.role === role).length;
  const off = people.filter((p) => !p.active).length;
  const { page } = await admin();
  await page.getByRole("button", { name: new RegExp(`^${managed.length} People\\. ${of("farm_owner")} farm owners?, ${of("inspector")} inspectors?, ${of("moderator")} moderators?$`) }).click();
  await readable(page, `${managed.length} people`);
  if (off) await readable(page, `${off} switched off, not counted`);
});

test("the home on a phone lists what needs attention, and has no farm map or charts", async () => {
  const { page } = await admin();
  const attention = page.getByRole("region", { name: "Needs attention" });
  await attention.getByText(/^\d+ parcels? (has|have) no owner$/).waitFor();
  assert.equal(await page.getByRole("region", { name: "Where things wait" }).count(), 0);
  assert.equal(await page.getByRole("application").count(), 0);
  await attention.getByRole("button", { name: "Give" }).first().click();
  await page.waitForURL(/\/(admin\/farm|farms)/);
});

test("a page opened from a link has a back arrow that leads home", async () => {
  const { page } = await admin("/admin/person/new");
  await page.getByRole("button", { name: "Go back" }).click();
  await page.getByRole("tab").first().waitFor();
  assert.equal(new URL(page.url()).pathname, "/");
});

test("a switch is drawn inside its card in Arabic", async () => {
  const owner = (await (await login("admin.one")).people()).find((p) => p.username === "owner.one");
  const { page } = await admin(`/admin/person/${owner.id}`, { language: "ar" });
  const toggle = page.getByRole("switch").first();
  await toggle.scrollIntoViewIfNeeded();
  // Everything that the switch draws (its line and its dot) is inside its own frame.
  const outside = await toggle.evaluate((input) => {
    const frame = input.parentElement.getBoundingClientRect();
    return [...input.parentElement.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width && (r.left < frame.left - 1 || r.right > frame.right + 1)).length;
  });
  assert.equal(outside, 0);
});

test("giving parcels: a press on the map or the list chooses, owners are named, and only the free ones can be taken", async () => {
  const own = await farmOfItsOwn({ parcels: 3 });
  const username = `t.${crypto.randomUUID().slice(0, 8)}`;
  const made = await own.admin.addPerson({ fullName: "Map owner", role: "farm_owner", username });
  const window = await app.phone({ width: 1360, height: 860 });
  await window.logIn("admin.one");
  await window.page.getByRole("navigation", { name: "Menu" }).waitFor();
  await window.go(`/admin/give/${made.profileId}`);
  const { page } = window;
  await page.getByRole("button", { name: /^Farm:/ }).click();
  await page.getByRole("radio", { name: new RegExp(own.name.split(" ").at(-1)) }).click(); // its name is shown in English letters
  const rows = page.getByRole("checkbox");
  await rows.nth(2).waitFor();
  const checked = () => rows.evaluateAll((all) => all.map((r) => r.getAttribute("aria-checked")));
  await page.getByRole("button", { name: "Only the 2 free" }).click();
  assert.equal((await checked()).filter((c) => c === "true").length, 2);
  // The owned one: pressed on the map, it is chosen in the list, with a warning and the owner's name.
  const owned = page.getByTestId(`shape-${own.parcels[0]}`);
  await owned.click();
  await page.getByText("This parcel already has an owner").waitFor();
  assert.equal((await checked()).filter((c) => c === "true").length, 3);
  await owned.click();
  await page.getByRole("button", { name: "Give 2 parcels" }).click();
  await page.getByText("Saved").first().waitFor();
  assert.equal((await own.admin.access()).filter((a) => a.person === made.profileId).length, 2);
});
