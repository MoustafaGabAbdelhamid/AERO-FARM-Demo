// Checks the app's colours: npm run check:colours
//   1. Every colour is written in src/constants, and nowhere else.
//   2. Text can be read on its background, in light and in dark: at least 4.5 to 1.
//   3. The colours of the states on the map are the ones that were checked for colour-blind people.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { LOOKS } from "../src/constants/labels.ts";
import { mapStyle, PALETTES } from "../src/constants/theme.ts";

const SRC = new URL("../src/", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");

test("colours are written only in src/constants", () => {
  const found = [];
  for (const file of readdirSync(SRC, { recursive: true })) {
    const path = file.replaceAll("\\", "/");
    if (!/\.tsx?$/.test(path) || path.startsWith("constants/")) continue;
    readFileSync(join(SRC, file), "utf8")
      .split("\n")
      .forEach((line, i) => {
        // rgba(${...}) only changes how see-through a given colour is.
        if (/["'`]#[0-9a-f]{3,8}["'`]|rgba?\(\s*\d/i.test(line)) found.push(`${path}:${i + 1} ${line.trim()}`);
      });
  }
  assert.deepEqual(found, []);
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

test("contrast is measured the standard way", () => {
  assert.equal(contrast("#000000", "#FFFFFF"), 21);
  assert.equal(contrast("#767676", "#FFFFFF").toFixed(2), "4.54");
});

// [text, background]
const TEXT = [
  ...["text", "textSecondary", "brand", "warningText", "successText", "dangerText"].flatMap((t) => [
    [t, "page"],
    [t, "card"],
  ]),
  ["text", "pressed"],
  ["textSecondary", "pressed"],
  ["text", "selectedTint"],
  ["textSecondary", "selectedTint"],
  ["brand", "selectedTint"],
  ["textSecondary", "sunk"],
  ["brand", "sunk"],
  ["brand", "chosen"],
  ["onBrand", "brand"],
  ["warningText", "warningTint"],
  ["successText", "successTint"],
  ["dangerText", "dangerTint"],
  ["onDanger", "danger"],
  ["heroText", "hero"],
  ["heroTextSecondary", "hero"],
  ["heroText", "heroTile"],
  ["heroTextSecondary", "heroTile"],
  ["onHeroButton", "heroButton"],
  ["onToast", "toast"],
  ["toastLink", "toast"],
];

for (const dark of [false, true])
  test(`text can be read in ${dark ? "dark" : "light"}`, () => {
    const colors = PALETTES[dark ? "dark" : "light"];
    const { STATUS, NEEDS_REPORT, IN_REVIEW } = LOOKS[dark ? "dark" : "light"];
    const weak = [];
    const check = (name, text, background, least = 4.5) => {
      assert.ok(text && background, `${name} has no colour`);
      const c = contrast(text, background);
      if (c < least) weak.push(`${name}: ${c.toFixed(2)}`);
    };
    for (const [t, b] of TEXT) check(`${t} on ${b}`, colors[t], colors[b]);
    for (const [name, s] of Object.entries({ ...STATUS, NEEDS_REPORT, IN_REVIEW })) check(`state ${name}`, s.text, s.tint);
    check("tag on the map", mapStyle.tagText, mapStyle.tagSolid);
    for (const [name, color] of Object.entries(mapStyle.sign)) check(`sign ${name} on a tag`, color, mapStyle.tagSolid);
    check("edge of a text field", colors.fieldBorder, colors.card, 3);
    assert.deepEqual(weak, []);
  });

test("the state colours on the map stay as they were checked", () => {
  for (const dark of [false, true]) {
    assert.deepEqual(Object.fromEntries(Object.entries(LOOKS[dark ? "dark" : "light"].STATUS).map(([k, s]) => [k, s.solid])), {
      healthy: "#17824F",
      watch: "#F7CB22",
      stressed: "#E4731A",
      critical: "#9E1B1B",
      noData: "#8A8F94",
      transition: "#A08C68",
    });
  }
});
