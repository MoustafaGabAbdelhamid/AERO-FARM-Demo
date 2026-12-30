// Checks the app's texts: npm run check:texts
//   1. Every text is there in both languages, with the same {{holes}}.
//   2. Arabic has all six forms of a count.
//   3. Every text the code asks for exists, and every text is asked for.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { pluralForm } from "../src/lib/i18n/plurals.ts";

const SRC = new URL("../src/", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const load = (language) => {
  const flat = {};
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o)) typeof v === "object" ? walk(v, `${path}${k}.`) : (flat[path + k] = v);
  };
  walk(JSON.parse(readFileSync(join(SRC, `lib/i18n/${language}.json`), "utf8")), "");
  return flat;
};
const en = load("en");
const ar = load("ar");
const holes = (text) => [...new Set(text.match(/{{\w+}}/g) ?? [])].sort();
const base = (key) => key.replace(/_(zero|one|two|few|many|other)$/, "");

test("both languages have the same texts", () => {
  assert.deepEqual([...new Set(Object.keys(ar).map(base))].sort(), [...new Set(Object.keys(en).map(base))].sort());
  for (const key of Object.keys(en)) if (ar[key] && !/_(zero|one|two)$/.test(key)) assert.deepEqual(holes(ar[key]), holes(en[key]), key);
});

// The phones' JavaScript doesn't know how Arabic counts, so the app brings its own rules.
test("the app counts as the languages do", () => {
  for (const language of ["ar", "en"]) {
    const known = new Intl.PluralRules(language);
    for (let n = 0; n <= 1205; n++) assert.equal(pluralForm(language, n), known.select(n), `${language} ${n}`);
  }
});

// Arabic counts in six ways. A missing one would be shown in English.
test("Arabic has every form of every count", () => {
  const missing = Object.keys(ar)
    .filter((k) => k.endsWith("_other"))
    .flatMap((k) => ["zero", "one", "two", "few", "many"].map((form) => `${base(k)}_${form}`))
    .filter((k) => !(k in ar));
  assert.deepEqual(missing, []);
});

test("the code and the texts fit together", () => {
  const code = readdirSync(SRC, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => readFileSync(join(SRC, f), "utf8"))
    .join("\n");
  const keys = new Set(Object.keys(en).map(base));
  const asked = [...code.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(asked.filter((k) => !keys.has(k)))], [], "asked for, but not written");
  // A key can be put together, like t(`state.${s}`): then its beginning counts.
  const beginnings = [...code.matchAll(/`([\w.]+\.)\${/g)].map((m) => m[1]);
  const unused = [...keys].filter((k) => !code.includes(`"${k}"`) && !beginnings.some((b) => k.startsWith(b)));
  assert.deepEqual(unused, [], "written, but never used");
});
