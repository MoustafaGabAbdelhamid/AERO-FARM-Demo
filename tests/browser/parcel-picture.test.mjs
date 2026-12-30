import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { build, open } from "../lib/app.mjs";
import { farm, parcel } from "../lib/names.mjs";
import { login } from "../lib/server.mjs";

let app;
before(async () => {
  if (!process.env.APP_IS_BUILT) build();
  app = await open();
});
after(() => app?.close());

const RED_OR_ORANGE = ["#E4731A", "#9E1B1B"];
/** What a parcel's small picture shows: how many squares in each colour. */
const drawn = (page, id) =>
  page.getByTestId(`picture-${id}`).first().evaluate((el) =>
    Object.fromEntries([...el.querySelectorAll("path")].map((p) => [p.getAttribute("fill").toUpperCase(), p.getAttribute("d").split("M").length - 1])),
  );
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test("a parcel's picture has its own squares, as many as the server gives, in their colours", async () => {
  const phone = await app.phone();
  await phone.logIn("moderator.one");
  await phone.page.getByRole("tab").first().waitFor();
  await phone.go(`/farm?id=${farm.green}`);
  const squares = await (await login("moderator.one")).squares(parcel.canal);
  await phone.page.getByTestId(`picture-${parcel.canal}`).locator("path").first().waitFor();
  const picture = await drawn(phone.page, parcel.canal);
  assert.equal(sum(picture), squares.length);
  assert.equal(RED_OR_ORANGE.reduce((n, c) => n + (picture[c] ?? 0), 0), squares.filter((s) => s.state === "not_healthy").length);
});

test("a parcel without a picture is grey, never green", async () => {
  const phone = await app.phone();
  await phone.logIn("moderator.one");
  await phone.page.getByRole("tab").first().waitFor();
  await phone.go(`/farm?id=${farm.hill}`);
  const picture = phone.page.getByTestId(`picture-${parcel.east}`).first();
  await picture.waitFor();
  assert.deepEqual(await picture.evaluate((el) => [...el.querySelectorAll("polygon, path")].map((p) => p.getAttribute("fill").toUpperCase())), ["#8A8F94"]);
});

test("when the squares can't load, the parcel keeps its shape in its state's colour", async () => {
  const phone = await app.phone();
  await phone.page.route("**/v1/parcels/*/squares*", (route) => route.abort());
  await phone.logIn("moderator.one");
  await phone.page.getByRole("tab").first().waitFor();
  await phone.go(`/farm?id=${farm.green}`);
  const picture = phone.page.getByTestId(`picture-${parcel.canal}`).first();
  await picture.waitFor();
  assert.deepEqual(await picture.evaluate((el) => [...el.querySelectorAll("polygon")].map((p) => p.getAttribute("fill").toUpperCase())), ["#E4731A"]);
});
