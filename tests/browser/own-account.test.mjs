// What a person does for themselves: the first password, the welcome page, the language, the number, the password.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, onTop, open, readable } from "../lib/app.mjs";
import { farm, parcel } from "../lib/names.mjs";
import { login, Refused } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

test("a new owner chooses a password, reads one page once, and the language follows to another phone", async () => {
  const username = `t.${crypto.randomUUID().slice(0, 8)}`;
  const boss = await login("admin.one");
  const made = await boss.addPerson({ fullName: "Someone new", role: "farm_owner", username });
  await boss.give(made.profileId, farm.green, parcel.canal);
  const first = await app.phone();
  await first.logIn(username, made.password, { firstTime: true });
  const { page } = first;
  await readable(page, "Choose your own password");
  assert.equal(await page.getByRole("tab").count(), 0); // nothing else can be opened
  await first.go("/account");
  await readable(page, "Choose your own password");
  const boxes = [page.getByRole("textbox", { name: "New password" }), page.getByRole("textbox", { name: "Write it again" })];
  await boxes[0].fill("short");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await readable(page, "Too short: at least 8 characters");
  await boxes[0].fill("my own words");
  await boxes[1].fill("my own wordz");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await readable(page, "The two are not the same");
  await boxes[1].fill("my own words");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await readable(page, "Your land, seen from space");
  await page.getByRole("button", { name: "Start" }).click();
  await readable(page, "Your details");
  await first.go("/");
  await onTop(page, page.getByText("Canal parcel")).first().waitFor();
  await first.go("/account");
  await page.getByRole("radio", { name: "العربية" }).click();
  await page.getByText("بياناتك").first().waitFor();
  const at = async (name) => (await page.getByRole("radio", { name }).boundingBox()).x;
  assert.ok((await at("English")) < (await at("العربية")), "English stays left, Arabic right");
  await page.waitForTimeout(500);

  // Another phone, in English: it turns Arabic by itself, and the welcome page doesn't come again.
  const second = await app.phone();
  await second.logIn(username, "my own words", { firstTime: true });
  await onTop(second.page, second.page.getByText("أرض الترعة")).first().waitFor();
  assert.equal(await second.page.getByText("مرحبًا بك").count(), 0);
  await assert.rejects(login(username, made.password), Refused);
});

test("in Account, everybody changes their number and password, and nothing else", async () => {
  const username = `t.${crypto.randomUUID().slice(0, 8)}`;
  const boss = await login("admin.one");
  const made = await boss.addPerson({ fullName: "Someone else", role: "inspector", username });
  const me = await login(username, made.password);
  await me.choosePassword("my own words");
  const phone = await app.phone();
  const { page } = phone;
  await phone.logIn(username, "my own words");
  await page.getByRole("tab").first().waitFor();
  await phone.go("/account");
  await page.getByRole("button", { name: /^Phone number/ }).click();
  const number = page.getByRole("dialog", { name: "Phone number" });
  await number.getByRole("textbox").fill("call me");
  await number.getByRole("button", { name: "Save the number" }).click();
  await number.getByText(/^This isn’t a phone number/).waitFor();
  await number.getByRole("textbox").fill("010 5550 0777");
  await number.getByRole("button", { name: "Save the number" }).click();
  await number.waitFor({ state: "hidden" });
  await page.getByText("010 5550 0777").waitFor();
  assert.equal((await me.me()).phone, "010 5550 0777");
  await page.getByRole("button", { name: "Change password" }).click();
  const change = page.getByRole("dialog", { name: "Change password" });
  await change.getByRole("textbox", { name: "Password you use now" }).fill("not this one");
  await change.getByRole("textbox", { name: "New password" }).fill("new own words");
  await change.getByRole("textbox", { name: "Write it again" }).fill("new own words");
  await change.getByRole("button", { name: "Save the password" }).click();
  await change.getByText("This isn’t the password you use now").waitFor();
  await change.getByRole("textbox", { name: "Password you use now" }).fill("my own words");
  await change.getByRole("button", { name: "Save the password" }).click();
  await readable(page, /^Password changed/);
  await assert.rejects(me.me(), Refused); // the other phone is logged out, this one isn't
  await phone.go("/account");
  await page.getByText("010 5550 0777").waitFor();
  await login(username, "new own words");
});
