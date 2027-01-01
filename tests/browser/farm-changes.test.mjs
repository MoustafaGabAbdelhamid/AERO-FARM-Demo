// The admin changes a farm and the access to it; the owner reads what changed, and shares a page.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { farm, parcel } from "../lib/names.mjs";
import { sql } from "../lib/copy-ours.mjs";
import { login } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function as(username, path, password) {
  const phone = await app.phone();
  await phone.logIn(username, password);
  await phone.page.getByRole("tab").first().waitFor();
  if (path) await phone.go(path);
  return phone;
}
const kmlOf = (...shapes) =>
  `<kml><Document>${shapes.map(([name, x, y, size]) => `<Placemark><name>${name}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]].map((p) => `${p.join(",")},0`).join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`).join("")}</Document></kml>`;
async function choose(page, kml) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose (a KML|another) file/ }).click();
  await (await chooser).setFiles({ name: "border.kml", mimeType: "application/vnd.google-earth.kml+xml", buffer: Buffer.from(kml) });
}

test("one parcel gets another border, with the changes told before saving", async () => {
  const own = await farmOfItsOwn();
  own.picture(daysAgo(2), "healthy");
  const [x, y] = sql(`select extensions.st_xmin(boundary), extensions.st_ymin(boundary) from public.parcels where id = '${own.parcels[0]}'`).trim().split("|").map(Number);
  const { page } = await as("admin.one", `/admin/parcel?id=${own.parcels[0]}`);
  await page.getByRole("button", { name: /^Replace the border/ }).click();
  await readable(page, /^Choose a KML file with the new border/);
  await choose(page, kmlOf(["x", x, y, 0.0004]));
  await page.getByText("Access, crop, reports and earlier weeks stay").waitFor();
  await page.getByText("New border").first().waitFor();
  await page.getByRole("button", { name: "Use the new border" }).click();
  await readable(page, "The border was replaced");
  assert.ok((await (await own.person("moderator", null)).squares(own.parcels[0])).length < 36);
});

test("one more parcel is added from a file with several shapes", async () => {
  const own = await farmOfItsOwn();
  const { page } = await as("admin.one", `/admin/farm?id=${own.id}`);
  await onTop(page, page.getByRole("button", { name: "Add a parcel" })).click();
  await choose(page, kmlOf(["شمال", 28.61, 22.02, 0.001], ["جنوب", 28.62, 22.02, 0.001]));
  await page.getByRole("radio", { name: "South" }).click();
  await page.getByRole("button", { name: /^Recorded crop/ }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Maize" }).click();
  await page.getByRole("button", { name: "Add the parcel" }).click();
  await readable(page, "The parcel was added");
  const mine = (await own.admin.parcels()).filter((p) => p.farm === own.id);
  assert.ok(mine.some((p) => p.name === "جنوب" && p.crop === "Maize"));
});

test("a parcel that has an owner is given to a second one only after a question", async () => {
  const boss = await login("admin.one");
  const username = `t.${crypto.randomUUID().slice(0, 8)}`;
  const made = await boss.addPerson({ fullName: "Second owner", role: "farm_owner", username });
  const { page } = await as("admin.one", `/admin/person/${made.profileId}`);
  await page.getByRole("button", { name: "Give parcels" }).click();
  const sheet = page.getByRole("dialog", { name: "Give parcels" });
  await sheet.getByRole("button", { name: /^Farm:/ }).click();
  await page.getByRole("radio", { name: "Green Farm" }).click();
  await sheet.getByRole("checkbox", { name: "House parcel" }).click();
  await page.waitForTimeout(500);
  await sheet.getByRole("button", { name: "Give 1 parcel" }).click();
  await sheet.getByText("This parcel already has an owner").waitFor();
  await sheet.getByText(/House parcel: .*Farm Owner 2/).waitFor();
  assert.equal((await boss.access()).filter((a) => a.person === made.profileId).length, 0);
  await sheet.getByRole("button", { name: "Give it to both" }).click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal((await boss.access()).filter((a) => a.person === made.profileId).length, 1);
});

test("an owner reads one line when a parcel is given or taken away", async () => {
  const own = await farmOfItsOwn({ parcels: 2 });
  own.picture(daysAgo(2), "healthy");
  const [owner] = own.owners;
  const { page } = await as(owner.username, null, "their-own-choice");
  await readable(page, "Your parcel is healthy");
  await readable(page, /We look again with every new picture\.$/);
  assert.equal(await page.getByText(/^The Admin gave you/).count(), 0); // the first time there is no news
  const id = (await own.admin.access()).find((a) => a.farm === own.id && a.parcel === own.parcels[0]).person;
  await own.admin.give(id, own.id, own.parcels[1]);
  await page.reload();
  await readable(page, "The Admin gave you Parcel 2.");
  await page.getByRole("button", { name: "OK" }).click();
  await page.reload();
  await readable(page, "All your parcels are healthy");
  assert.equal(await page.getByText(/^The Admin gave you/).count(), 0);
});

test("the page to share has the state and what to do, and nothing about places, scores or forecasts", async () => {
  const { page } = await as("owner.one", `/field/${parcel.canal}`);
  await page.getByText("From the sensor box on your parcel").waitFor().catch(() => {}); // only when its reading is fresh
  await page.getByRole("button", { name: "One page to share" }).click();
  await readable(page, "The page has no coordinates.");
  await page.evaluate(() => {
    const add = document.body.append.bind(document.body);
    document.body.append = (el) => {
      window.printed = el.srcdoc;
      return add(el);
    };
  });
  await page.getByRole("button", { name: "Print or save as PDF" }).click();
  const html = await page.evaluate(() => window.printed);
  for (const words of ["Canal parcel", "Green Farm", "Not Healthy", "Low water", "Wheat", "Contains modified Copernicus Sentinel data", "<svg"]) assert.ok(html.includes(words), words);
  assert.doesNotMatch(html.replace(/<svg.*<\/svg>/s, ""), /\b2[2-9]\.\d{2,}|\b3[01]\.\d{2,}|[Ss]core|week/);
});

test("one crop is chosen for all parcels of a file, then changed for one", async () => {
  const { page } = await as("admin.one", "/admin/import");
  await choose(page, kmlOf(["أ", 28.41, 22.3, 0.001], ["ب", 28.42, 22.3, 0.001], ["ج", 28.43, 22.3, 0.001]));
  await page.getByRole("textbox", { name: "Farm name" }).fill(`مزرعة ${crypto.randomUUID().slice(0, 6)}`);
  await page.getByRole("button", { name: /^Governorate/ }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Faiyum" }).click();
  await page.getByRole("button", { name: "Next: check the borders" }).click();
  await page.getByRole("button", { name: "Next: names and crops" }).click();
  await page.getByRole("button", { name: /^One crop for all parcels/ }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Rice" }).click();
  assert.equal(await page.getByRole("button", { name: "Crop: Rice" }).count(), 3);
  await page.getByRole("button", { name: "Crop: Rice" }).last().click();
  await page.getByRole("dialog").getByRole("radio", { name: "Cotton" }).click();
  assert.equal(await page.getByRole("button", { name: "Save the farm" }).isDisabled(), false);
  assert.ok(farm.green);
});
