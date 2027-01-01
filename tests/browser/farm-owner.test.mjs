import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, open, readable } from "../lib/app.mjs";
import { parcel } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

async function owner(username, options) {
  const phone = await app.phone(options);
  await phone.logIn(username);
  await phone.page.getByRole("tab").first().waitFor();
  return phone;
}

test("the home says first what needs the owner, with what to do, on a small phone too", async () => {
  const { page } = await owner("owner.one", { width: 360, height: 640 });
  await readable(page, "1 of 2 parcels needs you");
  await readable(page, "Canal parcel");
  await readable(page, /Plants are short of water/);
  const names = await page.getByText(/^(Canal|Long) parcel$/).allTextContents();
  assert.deepEqual(names.slice(0, 2), ["Canal parcel", "Long parcel"]); // the worst first
});

test("an owner with parcels on two farms sees all of them, with the farm's name", async () => {
  const { page } = await owner("owner.two");
  await readable(page, "2 of 3 parcels need you");
  for (const name of ["Canal parcel", "House parcel", "East parcel"]) await page.getByText(name, { exact: true }).first().waitFor();
  assert.ok((await page.getByText("Hill Farm").count()) >= 1);
});

test("“Show me where” opens the parcel, and a tap on a square says what is wrong there", async () => {
  const phone = await owner("owner.one");
  const { page } = phone;
  await page.getByRole("button", { name: "Show me where" }).click();
  await readable(page, "Low water");
  await readable(page, "Tap a square to see it");
  await page.locator('polygon[fill="#9E1B1B"]').first().click();
  await readable(page, "This square");
  await readable(page, /Plants are very dry/);
  assert.equal(await page.getByText("Tap a square to see it").count(), 0);
  await page.getByRole("button", { name: "Close" }).click();
  await readable(page, "Canal parcel");

  // Tapped once: the hint doesn't come back, also when the app is opened again.
  await phone.go(`/field/${parcel.canal}`);
  await page.locator('polygon[fill="#9E1B1B"]').first().waitFor();
  assert.equal(await page.getByText("Tap a square to see it").count(), 0);
});

test("“I did it” works on the parcel's page too, and can be undone", async () => {
  const phone = await owner("owner.one");
  await phone.go(`/field/${parcel.canal}`);
  const done = async () => (await (await login("owner.one")).alerts()).find((a) => a.parcel === parcel.canal).done;
  await phone.page.getByRole("button", { name: "I did it" }).click();
  await readable(phone.page, "Moved to Done");
  assert.equal(await done(), true);
  await phone.page.getByRole("button", { name: "Undo" }).click();
  await phone.page.getByRole("button", { name: "I did it" }).waitFor();
  assert.equal(await done(), false);
});

test("a new parcel says that its first picture is on its way, with no broken date", async () => {
  const phone = await owner("owner.two");
  await phone.go(`/field/${parcel.east}`);
  await readable(phone.page, "The first picture is on its way");
  assert.doesNotMatch(await phone.page.locator("body").innerText(), /Invalid|Tap a square/);
});

test("an old picture says: look first", async () => {
  const phone = await app.phone();
  // The same answer from the server, as if the picture was three weeks old.
  await phone.page.route("**/v1/parcels", async (route) => {
    const answer = await route.fetch();
    const picture = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
    const { parcels } = await answer.json();
    await route.fulfill({ response: answer, json: { parcels: parcels.map((p) => ({ ...p, states: p.states.map((s) => ({ ...s, picture })) })) } });
  });
  await phone.logIn("owner.one");
  await readable(phone.page, "This picture is 21 days old. Look at the parcel first.");
  await readable(phone.page, /^If you see the problem: /);
});

test("an owner reads no score and no forecast", async () => {
  const phone = await owner("owner.one");
  const all = [];
  for (const path of ["/", `/field/${parcel.canal}`, "/alerts"]) {
    await phone.go(path);
    await phone.page.getByText(/Canal parcel/).first().waitFor();
    all.push(await phone.page.locator("body").innerText());
  }
  assert.doesNotMatch(all.join("\n"), /\d ?%|Health score|Next week|2 weeks/);
});
