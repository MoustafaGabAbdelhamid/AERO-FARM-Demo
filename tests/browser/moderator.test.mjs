import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { farm, parcel } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

const TRIAL = "Results come from a trial model. Check in the field before you act.";
let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function moderator(path, options) {
  const phone = await app.phone(options);
  await phone.logIn("moderator.one");
  await phone.page.getByRole("tab").first().waitFor();
  if (path) await phone.go(path);
  return phone;
}
const colourOf = (page, id) => page.getByTestId(`shape-${id}`).getAttribute("fill");

test("a farm card shows how much of the farm is in each state, the worst farm first", async () => {
  const { page } = await moderator();
  await readable(page, "2 parcels are not healthy");
  await readable(page, "2 not healthy");
  // House 3.0 + Canal 4.1 feddan are not healthy.
  await page.getByLabel(/^Not Healthy: 7\.\d feddan, .*Healthy: .*Seasonal Transition: /).waitFor();
  const names = await page.getByText(/^(Green|Hill) Farm$/).allTextContents();
  assert.deepEqual(names, ["Green Farm", "Hill Farm"]);
  await readable(page, "No picture yet");
  await readable(page, TRIAL);
});

test("now, next week and in 2 weeks are one row, and the map changes with it", async () => {
  const states = await (await login("moderator.one")).states();
  const changes = states.find((s) => s.when === "in 2 weeks" && s.state === "not_healthy" && states.some((n) => n.parcel === s.parcel && n.when === "now" && n.state === "healthy"));
  assert.ok(changes, "the made-up data has a parcel that gets worse");
  const { page } = await moderator(`/farm?id=${farm.green}`);
  await readable(page, "Green Farm");
  await readable(page, /^Picture of/);
  const now = await colourOf(page, changes.parcel);
  await page.getByRole("radio", { name: "In 2 weeks" }).click();
  await readable(page, /^Forecast for .*, made from the picture of/);
  await page.getByText("Now healthy").waitFor();
  assert.notEqual(await colourOf(page, changes.parcel), now);
  await onTop(page, page.getByText(TRIAL)).waitFor();
});

test("every parcel has its name on the map, also when it is very small", async () => {
  const { page } = await moderator(`/farm?id=${farm.green}`);
  const map = page.getByRole("application");
  const names = ["Canal parcel", "Palm parcel", "Long parcel", "House parcel", "South parcel"];
  for (const name of names) await map.getByText(name, { exact: true }).waitFor();
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Zoom out" }).click();
  for (const name of names) await map.getByText(name, { exact: true }).waitFor();
  // No name lies on another or behind the credits, and none is behind the panel.
  await page.waitForTimeout(300);
  for (const name of names) await map.getByText(name, { exact: true }).click({ trial: true });
  const boxes = await Promise.all([...names.map((n) => map.getByText(n, { exact: true })), map.getByText(/Esri/)].map((t) => t.boundingBox()));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height, JSON.stringify([a, b]))));
});

test("the list can show only the parcels that are not healthy", async () => {
  const { page } = await moderator(`/farm?id=${farm.green}`);
  await page.getByRole("button", { name: /Palm parcel/ }).waitFor();
  await page.getByRole("radio", { name: "Not healthy 2" }).click();
  await page.getByRole("button", { name: /Palm parcel/ }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: /House parcel/ }).click();
  await page.waitForURL(new RegExp(parcel.house));
});

test("the parcel page shows the state, then what comes next, then the measures", async () => {
  const { page } = await moderator(`/field/${parcel.canal}`);
  await readable(page, /^\d+ of \d+ squares are not healthy\.$/);
  await readable(page, "Low water");
  const heights = [];
  for (const words of ["Canal parcel", "What comes next", "Measures, out of 100"]) heights.push((await onTop(page, page.getByText(words, { exact: true })).first().boundingBox()).y);
  assert.deepEqual(heights, [...heights].sort((a, b) => a - b));
  await onTop(page, page.getByText(TRIAL)).waitFor();
  await page.getByText("Farm Owner 2", { exact: true }).waitFor();
});

test("a tap on a square shows its own measures", async () => {
  const { page } = await moderator(`/field/${parcel.canal}`);
  await readable(page, "Tap a square to see its measures");
  await page.locator('polygon[fill="#9E1B1B"]').first().click();
  await readable(page, "This square");
  await page.getByLabel(/^Water: \d+$/).waitFor();
});

test("the history has a line of the score, broken where there was no clear picture", async () => {
  const phone = await moderator(`/field/${parcel.canal}`);
  const { page } = phone;
  await page.getByRole("button", { name: "History" }).click();
  await readable(page, /^The score fell from \d+ to \d+ in 3 weeks$/); // the trouble in the made-up data starts three weeks ago
  const line = await page.getByTestId("score-line").getAttribute("d");
  assert.equal(line.match(/M/g).length, 3); // 13 weeks, clouds in two of them: three pieces
  await readable(page, "Every picture");
  await readable(page, "Clouds");
  await onTop(page, page.getByText(TRIAL)).waitFor();
  // An earlier week opens the parcel as it was then, without forecasts.
  await onTop(page, page.getByRole("button", { name: /, Healthy, \d+$/ })).first().click();
  await readable(page, /^The parcel on /);
  assert.equal(await onTop(page, page.getByText("What comes next")).count(), 0);
  await page.getByRole("button", { name: "Back to now" }).click();
  await readable(page, "What comes next");
});

test("a moderator suggests a visit in two steps, and follows the answer in their own list", async () => {
  const word = Math.random().toString(36).slice(2, 8);
  const { page } = await moderator(`/field/${parcel.canal}`);
  await onTop(page, page.getByRole("button", { name: "Suggest a visit" })).click();
  await readable(page, "Tap the squares to visit");
  const next = page.getByRole("button", { name: "Next: say why" });
  assert.equal(await next.isDisabled(), true);
  const squares = onTop(page, page.locator("polygon"));
  await squares.nth(20).click();
  await squares.nth(40).click();
  await readable(page, "2 squares chosen");
  await next.click();
  await page.getByRole("textbox").fill(`Dry since Monday ${word}`);
  await page.getByRole("button", { name: "Send the suggestion" }).click();
  await readable(page, "Suggestion sent");
  await page.goto(new URL("/suggestions", page.url()).href);
  await readable(page, `Dry since Monday ${word}`);
  await onTop(page, page.getByText("Waiting for the Admin")).first().waitFor();
  const boss = await login("admin.one");
  const { id } = (await boss.send("GET", "/suggestions")).suggestions.find((s) => s.reason.includes(word));
  await boss.send("POST", `/admin/suggestions/${id}`, { accept: false, answer: `Next week ${word}` });
  await page.reload();
  await page.getByText(`Next week ${word}`).waitFor();
});

test("the parcel page says whether the owners acted, and has the approved reports to read", async () => {
  const phone = await moderator(`/field/${parcel.canal}`);
  await phone.page.getByText("Did the owners act?").waitFor();
  await phone.page.getByText(/^Alert open since/).first().waitFor();
  await phone.go(`/field/${parcel.south}`);
  await phone.page.getByText("Approved reports").waitFor();
  await phone.page.getByRole("button", { name: /^Seen: / }).first().click();
  await readable(phone.page, "Approved report");
  await phone.page.getByRole("button", { name: /^Photo 1 of South parcel/ }).waitFor();
  assert.equal(await onTop(phone.page, phone.page.getByRole("button", { name: /Approve|Reject|Update/ })).count(), 0);
});
