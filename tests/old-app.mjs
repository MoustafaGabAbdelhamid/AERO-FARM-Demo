// People update the app late. So before a release: the app and the browser tests of the LAST release, against
// the backend as it is now.   npm run test:old-app   (about 10 minutes; needs Docker and no running copy)
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { running } from "./lib/copy.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
if (running()) throw new Error("Stop the running copy first: npm run down");
const tag = process.argv[2] ?? git("tag", "--list", "release-*", "--sort=-refname").split("\n")[0];
if (!tag) throw new Error("There is no release yet");

const old = join(mkdtempSync(join(tmpdir(), "aerofarm-old-app-")), "code");
git("worktree", "add", "--detach", old, tag);
let failed = true;
try {
  // Today's made-up data: it is made the way the backend allows now (a visit starts from a suggestion).
  cpSync(join(ROOT, "tests", "made-up"), join(old, "tests", "made-up"), { recursive: true });
  // And today's helpers: one starts the copy with BACKEND_TO_TEST, one makes a new request the way that is allowed.
  for (const helper of ["copy-ours.mjs", "requests.mjs"]) cpSync(join(ROOT, "tests", "lib", helper), join(old, "tests", "lib", helper));
  for (const part of ["app", "tests"]) execFileSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: join(old, part), shell: true, stdio: "inherit" });
  console.log(`The app of ${tag} with today's backend`);
  failed = spawnSync(process.execPath, ["run.mjs", "browser"], { cwd: join(old, "tests"), stdio: "inherit", env: { ...process.env, BACKEND_TO_TEST: join(ROOT, "server") } }).status !== 0;
} finally {
  spawnSync("git", ["worktree", "remove", "--force", old], { cwd: ROOT, stdio: "inherit" });
  rmSync(join(old, ".."), { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
