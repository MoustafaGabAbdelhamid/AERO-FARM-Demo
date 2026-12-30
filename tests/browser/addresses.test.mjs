import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { build, open, readable } from "../lib/app.mjs";
import { who } from "../lib/names.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

test("an admin page opens by its address, also after a reload", async () => {
  const phone = await app.phone();
  await phone.logIn("admin.one");
  await readable(phone.page, "Dashboard");
  await phone.go(`/admin/person/${who["owner.one"]}`);
  await readable(phone.page, "Farm Owner 1");
  await phone.page.reload();
  await readable(phone.page, "Farm Owner 1");
});

test("an admin page doesn't open for an owner", async () => {
  const phone = await app.phone();
  await phone.logIn("owner.one");
  await readable(phone.page, "1 of 2 parcels needs you");
  await phone.go(`/admin/person/${who["owner.two"]}`);
  await readable(phone.page, "My farm");
  if (await phone.page.getByText("Farm Owner 2").count()) throw new Error("an owner reads an admin page");
});

test("every page file has a page in it", () => {
  const pages = new URL("../../app/src/app/", import.meta.url);
  const empty = readdirSync(pages, { recursive: true }).filter((f) => f.endsWith(".tsx") && !/export default|as default|export \{ default \}/.test(readFileSync(new URL(f.replaceAll("\\", "/"), pages), "utf8")));
  assert.deepEqual(empty, []);
});
