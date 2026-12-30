import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, open, readable } from "../lib/app.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

/** The colour that fills the window behind a text. */
const behind = (page, text) =>
  page.getByText(text).filter({ visible: true }).first().evaluate((el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      if (c !== "rgba(0, 0, 0, 0)" && e.getBoundingClientRect().height >= window.innerHeight / 2) return c;
    }
    return null;
  });

test("changing to dark works at once, stays on Account, and is remembered", async () => {
  const phone = await app.phone();
  const { page } = phone;
  await phone.logIn("owner.one");
  await readable(page, "1 of 2 parcels needs you");
  await page.getByRole("tab", { name: /Account/ }).click();
  await readable(page, "Log out");
  assert.equal(await behind(page, "Log out"), "rgb(243, 245, 240)");

  // Today the look is chosen from a list, from ticket 69 on with one tap.
  if (!(await page.getByText("Dark", { exact: true }).isVisible())) await page.getByRole("button", { name: /Look/ }).click();
  await page.getByText("Dark", { exact: true }).click();
  await page.waitForTimeout(800);
  await readable(page, "Log out");
  assert.equal(await behind(page, "Log out"), "rgb(12, 23, 27)");
  assert.match(page.url(), /\/account$/);

  await page.reload();
  await readable(page, "Log out");
  assert.equal(await behind(page, "Log out"), "rgb(12, 23, 27)");
});
