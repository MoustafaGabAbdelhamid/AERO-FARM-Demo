// The app says what is really going on: no internet, switched off, clouds, too old, something broken.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { sql } from "../lib/copy-ours.mjs";
import { daysAgo, farmOfItsOwn } from "../lib/farm-of-its-own.mjs";
import { farm, parcel, who } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function person(username, options) {
  const phone = await app.phone(options);
  await phone.logIn(username);
  await phone.page.getByRole("tab").first().waitFor();
  return phone;
}
const noInternet = (page, path = "**/v1/**") => page.route(path, (route) => route.abort());

test("a switched-off person sees one page that says so, after login and at every start, and no farm", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.off");
  await readable(phone.page, "This account is switched off. Ask the Admin.");
  await phone.go("/");
  await readable(phone.page, "This account is switched off. Ask the Admin.");
  assert.doesNotMatch(await phone.page.locator("body").innerText(), /parcel|farm(?!s or send)/i);
  await phone.page.getByRole("button", { name: "Log out" }).click();
  await phone.page.getByRole("button", { name: "Log in" }).waitFor();
});

test("a person who is switched off while the app is open sees it at the next start", async () => {
  const phone = await person("moderator.two");
  const admin = await login("admin.one");
  await admin.setActive(who["moderator.two"], false);
  await phone.go("/");
  await readable(phone.page, "This account is switched off. Ask the Admin.");
  await admin.setActive(who["moderator.two"], true);
  await phone.go("/");
  await phone.page.getByRole("tab").first().waitFor();
});

test("a login without a person is logged out with a clear message", async () => {
  const phone = await app.phone();
  await phone.logIn("nobody.one");
  await readable(phone.page, /^This login has no profile any more/);
});

test("logging out works without internet, on this phone only", async () => {
  const one = await person("owner.one");
  const other = await person("owner.one");
  await one.page.getByRole("tab", { name: /Account/ }).click();
  await noInternet(one.page);
  await one.page.getByRole("button", { name: "Log out" }).click();
  await one.page.getByRole("dialog").getByRole("button", { name: "Log out" }).click();
  await one.page.getByRole("button", { name: "Log in" }).waitFor();
  await other.go("/");
  await other.page.getByRole("tab").first().waitFor();
});

test("without internet, “Try again” is there after a few seconds, and works", async () => {
  const phone = await person("owner.one");
  await noInternet(phone.page, "**/v1/parcels");
  await phone.go("/");
  const from = Date.now();
  await readable(phone.page, "Couldn't load your parcels");
  assert.ok(Date.now() - from < 7000);
  await phone.page.unroute("**/v1/parcels");
  await phone.page.getByRole("button", { name: "Try again" }).click();
  await readable(phone.page, "1 of 2 parcels needs you");
});

test("alerts that can't load say so, never “No alerts”", async () => {
  const phone = await person("owner.one");
  await noInternet(phone.page, "**/v1/alerts");
  await phone.go("/alerts");
  await readable(phone.page, "Couldn’t load your alerts");
  assert.equal(await phone.page.getByText("No alerts").count(), 0);
});

test("“I did it” that wasn't saved says so, and the alert stays", async () => {
  const { page } = await person("owner.one");
  await page.getByRole("tab", { name: /Alerts/ }).click();
  await page.getByRole("button", { name: "I did it" }).waitFor();
  await noInternet(page, "**/v1/alerts/*");
  await page.getByRole("button", { name: "I did it" }).click();
  await readable(page, "“I did it” wasn’t saved. Tap it again.");
  await page.getByRole("button", { name: "OK" }).click();
  await page.getByRole("button", { name: "I did it" }).waitFor();
});

test("squares that can't load give a message, and the state is still there", async () => {
  const phone = await person("owner.one");
  await noInternet(phone.page, "**/squares*");
  await phone.go(`/field/${parcel.canal}`);
  await readable(phone.page, "The squares couldn’t load");
  await readable(phone.page, "Not Healthy");
});

test("clouds are named beside the last clear state, with that picture's date", async () => {
  const own = await farmOfItsOwn();
  own.picture(daysAgo(9), "not_healthy");
  own.picture(daysAgo(2), "no_data");
  const phone = await app.phone();
  await phone.page.goto("about:blank");
  const username = sql(`select username from public.profiles where id = '${own.owners[0].id}'`).trim();
  sql(`update login.account set password = (select password from login.account a join login."user" u on u.id = a."userId" where u.username = 'owner.one') where "userId" = '${own.owners[0].id}'`);
  await phone.logIn(username);
  await readable(phone.page, "Clouds this week");
  await readable(phone.page, "Not Healthy");
  await readable(phone.page, /, 9 days ago$/);
});

test("an app that is too old may look, but is asked to update before it sends", async () => {
  const { page } = await person("owner.one");
  await page.route("**/v1/alerts/*", (route) => route.fulfill({ status: 426, json: { error: "update_needed" } }));
  await page.getByRole("tab", { name: /Alerts/ }).click();
  await page.getByRole("button", { name: "I did it" }).click();
  await readable(page, "Update the app before you send");
  await page.getByRole("button", { name: "Go on without sending" }).click();
  await page.getByRole("tab").first().waitFor();
});

test("the backend refuses changes of an old version, and still shows it everything", async () => {
  const { url } = (await import("../lib/copy.mjs")).running();
  const r = await fetch(`${url}/v1/login`, { method: "POST", headers: { "content-type": "application/json", "x-aerofarm-version": "1.0.0", "x-aerofarm-client": "phone" }, body: JSON.stringify({ username: "owner.one", password: (await import("../made-up/data.mjs")).PASSWORD }) });
  const { key } = await r.json();
  const headers = { authorization: `Bearer ${key}`, "x-aerofarm-version": "1.0.0", "content-type": "application/json" };
  assert.equal((await fetch(`${url}/v1/parcels`, { headers })).status, 200);
  assert.equal((await fetch(`${url}/v1/me`, { method: "PATCH", headers, body: '{"language":"en"}' })).status, 426);
});

test("an error in the app reaches the backend, without names or numbers in it", async () => {
  const { page } = await person("owner.one");
  await page.evaluate(() => setTimeout(() => { throw new Error("made-up trouble with 'أرض الترعة' at 22.49833, phone 01055500101"); }, 0));
  await page.waitForTimeout(800);
  const kept = sql("select what from upkeep.errors where what like '%made-up trouble%'").trim();
  assert.match(kept, /made-up trouble with <text> at <number>, phone <number>/);
});

test("the admin is warned about a farm whose pictures failed", async () => {
  sql(`insert into public.sat_jobs (farm_id, state) values ('${farm.hill}', 'failed') on conflict (farm_id) do update set state = 'failed'`);
  const { page } = await person("admin.one");
  await readable(page, "Hill Farm: pictures failed");
  await onTop(page, page.getByRole("button", { name: "Open the farm" })).first().click();
  await page.waitForURL(new RegExp(farm.hill));
  sql(`update public.sat_jobs set state = 'done' where farm_id = '${farm.hill}'`);
});
