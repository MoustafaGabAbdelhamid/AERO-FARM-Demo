// npm test            starts a throwaway copy of the server with made-up farms, runs all tests, removes it
// npm run test:server | test:browser    only one kind
// npm run up | down   keeps the copy, to look at the app or to run tests again and again
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

import { build } from "./lib/app.mjs";
import { remove, running, start } from "./lib/copy.mjs";
import { fill } from "./made-up/fill.mjs";

const args = process.argv.slice(2);
const kinds = args.filter((a) => !a.startsWith("--"));
const timed = async (label, work) => {
  const from = Date.now();
  const result = await work();
  console.log(`${label} (${Math.round((Date.now() - from) / 1000)} s)`);
  return result;
};
async function up() {
  await remove(); // what is left of a run that was stopped halfway
  const copy = await timed("Test copy started", start);
  await timed("Made-up farms and people added", () => fill(copy));
}

if (args.includes("--down")) {
  await remove();
} else if (args.includes("--up")) {
  await up();
} else {
  const kept = running();
  let failed = true;
  try {
    if (!kept) await up();
    const files = (kinds.length ? kinds : ["server", "browser"]).flatMap((k) =>
      readdirSync(new URL(`./${k}/`, import.meta.url)).filter((f) => f.endsWith(".test.mjs")).map((f) => `${k}/${f}`),
    );
    // Built once for all files, so a change made while they run can't mix with it.
    if (files.some((f) => f.startsWith("browser/")) && !process.env.APP_IS_BUILT) await timed("App built", async () => build());
    failed = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], { stdio: "inherit", cwd: new URL(".", import.meta.url), env: { ...process.env, APP_IS_BUILT: "1" } }).status !== 0;
  } finally {
    if (!kept) await remove();
  }
  process.exitCode = failed ? 1 : 0;
}
