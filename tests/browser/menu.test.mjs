import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, open, readable } from "../lib/app.mjs";
import { login } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

const MENU = {
  "owner.one": ["My farm", "Alerts", "Account"],
  "inspector.one": ["Reports", "Map", "Account"],
  "moderator.one": ["Farms", "Suggestions", "Account"],
  "admin.one": ["Dashboard", "Reports", "Farms", "People"],
};
const words = (page) => page.getByRole("tab").evaluateAll((tabs) => tabs.map((t) => t.textContent.replace(/[\u200f\d٠-٩]/g, "").trim()));

for (const [username, menu] of Object.entries(MENU))
  test(`${username} has the menu ${menu.join(", ")}`, async () => {
    const phone = await app.phone();
    await phone.logIn(username);
    await phone.page.getByRole("tab").first().waitFor();
    assert.deepEqual(await words(phone.page), menu);
  });

for (const language of ["en", "ar"])
  test(`the names in the admin's menu fit on a small phone (${language})`, async () => {
    const { page, logIn } = await app.phone({ language, width: 320, height: 568 });
    await logIn("admin.one");
    await page.getByRole("tab").first().waitFor();
    await page.waitForTimeout(500);
    const cut = await page.getByRole("tab").evaluateAll((tabs) =>
      tabs.flatMap((t) => [...t.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)),
    );
    assert.deepEqual(cut, []);
  });

test("the admin's menu says how many reports and suggestions wait, and so does the dashboard", async () => {
  const boss = await login("admin.one");
  const suggested = (await boss.send("GET", "/suggestions")).suggestions.filter((s) => s.state === "waiting").length;
  const waiting = (await boss.reports()).filter((r) => !r.review && r.request).length + suggested;
  const { page, logIn } = await app.phone();
  await logIn("admin.one");
  await readable(page, new RegExp(`^${waiting} things? waits? for you$`));
  assert.match(await page.getByRole("tab", { name: /Reports/ }).textContent(), new RegExp(String(waiting)));
});

test("Account is a button for the admin, and back leads to the same page again", async () => {
  const { page, logIn } = await app.phone();
  await logIn("admin.one");
  await page.getByRole("tab", { name: /People/ }).click();
  await readable(page, /people$/);
  // The pages of the other tabs stay loaded behind this one, closed to people (inert).
  await page.locator(':not([inert] *)[aria-label="Account"][role="button"]').click();
  await readable(page, "Log out");
  await page.getByRole("button", { name: "Go back" }).filter({ visible: true }).click();
  await readable(page, /people$/);
});

test("old addresses still open the right page", async () => {
  const phone = await app.phone();
  await phone.logIn("admin.one");
  await phone.page.getByRole("tab").first().waitFor();
  for (const [old, now] of [["/admin/farms", "/farms"], ["/admin/people", "/people"], ["/admin/photos", "/reports"]]) {
    await phone.go(old);
    await phone.page.waitForURL((u) => u.pathname === now);
  }
});

test("an owner can't open the admin's places", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.one");
  await phone.page.getByRole("tab").first().waitFor();
  for (const place of ["/people", "/farms", "/reports"]) {
    await phone.go(place);
    await phone.page.getByRole("tab").first().waitFor();
    assert.equal(await phone.page.getByText(/Add a person|Add a farm|waits? for you/).filter({ visible: true }).count(), 0, place);
  }
});
