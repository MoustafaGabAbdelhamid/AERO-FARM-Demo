// Checks the rule that keeps a phone map on its parcel: npm run check:maps
import assert from "node:assert/strict";
import { test } from "node:test";

import { regionBackInside } from "../src/lib/mapBounds.ts";

const METRE = 1 / 111320;
const shape = (width, height) => [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => ({ longitude: 28.7 + x * METRE, latitude: 22.5 + y * METRE }));

/** What a tall phone shows after framing a shape above a panel that covers `covered` of the map. */
function framed(width, height, covered) {
  const tall = 2.1; // the map's height for a width of 1
  const metres = Math.max(width * 1.1, (height * 1.1) / (tall * (1 - covered))); // across the screen
  const latitudeDelta = metres * tall * METRE;
  return { longitude: 28.7 + (width / 2) * METRE, latitude: 22.5 + (height / 2) * METRE - (latitudeDelta * covered) / 2, longitudeDelta: metres * METRE, latitudeDelta };
}

test("a framed parcel of any shape stays where it is, with and without a panel", () => {
  for (const [w, h] of [[150, 120], [180, 70], [70, 180], [20, 20], [900, 60], [60, 900], [3000, 2500]])
    for (const covered of [0, 0.52]) assert.equal(regionBackInside(framed(w, h, covered), shape(w, h), covered), null, `${w} x ${h} m, ${covered} covered`);
});

test("a map dragged or zoomed far away comes back", () => {
  const at = framed(150, 120, 0.52);
  const back = regionBackInside({ ...at, latitude: at.latitude + 0.1 }, shape(150, 120), 0.52);
  assert.ok(Math.abs(back.latitude - 22.5) < 0.003);
  assert.ok(regionBackInside({ ...at, latitudeDelta: 5, longitudeDelta: 5 }, shape(150, 120), 0.52).latitudeDelta < 0.02);
});
