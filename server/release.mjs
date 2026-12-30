// Publishes the backend on Railway:   npm run release          a new version
//                                     npm run release -- back  the version before
//                                     npm run release -- restore <file>  fills an EMPTY database from a backup
// First a fresh backup comes to this computer. Then the new version starts beside the old one: only when it
// answers does Railway send people to it, so a version that doesn't start changes nothing.
// What Railway runs (health check, volumes) is in .railway/railway.ts and changes with `config apply`.
// The database only grows (see db/): the version before also works with a newer database.
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { fetchBackup } from "./fetch-backup.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const git = (...args) => execFileSync("git", args, { encoding: "utf8", cwd: HERE }).trim();
const railway = (...args) => execFileSync("npx", ["-y", "@railway/cli", ...args], { cwd: HERE, shell: true, stdio: "inherit" });
process.loadEnvFile(join(HERE, ".env.release"));
const back = process.argv[2] === "back";
const restore = process.argv[2] === "restore" ? process.argv[3] : null;
if (process.argv[2] === "restore" && !restore) throw new Error("Which backup? npm run release -- restore <file>");
const first = process.argv[2] === "first" || restore; // there is nothing to back up yet

if (git("status", "--porcelain", "--", ".")) throw new Error("Commit first: a release must be a version that can be found again");
if (!first) {
  const { file, size } = await fetchBackup({ now: true });
  console.log(`Backup first: ${file} (${(size / 1e6).toFixed(1)} MB)`);
}
const releases = git("tag", "--list", "release-*", "--sort=-creatordate").split("\n").filter(Boolean);
const version = back ? releases[1] : "HEAD";
if (!version) throw new Error("There is no earlier release");

// Exactly what is committed, not what lies around in this folder.
const folder = mkdtempSync(join(tmpdir(), "aerofarm-release-"));
execFileSync("tar", ["-x"], { cwd: folder, input: execFileSync("git", ["archive", version, "."], { cwd: HERE, maxBuffer: 256 * 1024 * 1024 }) });
for (const f of ["node_modules"]) rmSync(join(folder, f), { recursive: true, force: true });
if (restore) {
  // The backup is encrypted and travels inside this one version. A database with anything in it is left alone.
  copyFileSync(restore, join(folder, "start.backup"));
  appendFileSync(join(folder, "Dockerfile"), "\nCOPY start.backup /start/start.backup\nENV RESTORE_FROM=/start/start.backup\n");
}
try {
  railway("up", `"${folder}"`, "--path-as-root", "--service", "backend", "--ci");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
const answer = await fetch(`${process.env.BACKEND_URL}/v1/health`, { signal: AbortSignal.timeout(20_000) });
if (!answer.ok) throw new Error(`The backend answers ${answer.status}`);
if (!back && !restore) git("tag", `release-${new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}`);
console.log(back ? `Back to ${version}` : "Released");
