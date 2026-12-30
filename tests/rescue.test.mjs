// The rescue, practised from start to end with the real container: an encrypted backup of the made-up farms,
// an empty machine, and everything back. Needs Docker; takes about a minute:   npm run test:rescue
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { SETTINGS } from "./lib/copy-ours.mjs";
import { running } from "./lib/copy.mjs";
import { connect } from "./lib/server-ours.mjs";

const NET = "aerofarm-rescue";
const PASSWORD = "only-for-practice-0123456789";
const KEY = "k".repeat(40);
const WORK = join(tmpdir(), "aerofarm-rescue");
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MSYS_NO_PATHCONV: "1" } }).trim();
const quiet = (...args) => spawnSync("docker", args);
const get = (url, headers = {}) => fetch(url, { headers, signal: AbortSignal.timeout(3000) }).catch(() => ({ ok: false }));
const until = async (ready, what) => {
  for (let i = 0; i < 120; i++) {
    if (await ready()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what} didn't start`);
};
const COUNTS = `select json_object_agg(t, n) from (${["farms", "parcels", "parcel_pixels", "pixel_results", "parcel_status", "weekly_runs", "profiles", "assignments", "report_requests", "inspections", "inspection_photos", "alerts", "devices", "sensor_readings"].map((t) => `select '${t}' as t, (select count(*) from public.${t}) as n`).join(" union all ")} union all select 'policies', count(*) from pg_policies union all select 'logins', count(*) from login.account) x`;
const counts = (container) => JSON.parse(docker("exec", container, "psql", "-U", "postgres", "-d", "farm", "-qAt", "-c", COUNTS));
const env = (database, extra = {}) => Object.entries({ DATABASE_URL: `postgres://postgres:${database === "aerofarm-tests-db" ? "only-for-tests" : "new-machine"}@${database}:5432/farm`, LOGIN_SECRET: SETTINGS.LOGIN_SECRET, HTTPS: "off", BACKUP_PASSWORD: PASSWORD, BACKUP_KEY: KEY, ...extra }).flatMap(([k, v]) => ["-e", `${k}=${v}`]);

const clean = () => {
  quiet("rm", "-f", "-v", "rescue-db", "rescue-backend");
  quiet("network", "disconnect", NET, "aerofarm-tests-db");
  quiet("network", "rm", NET);
};
before(() => {
  assert.ok(running(), "npm run up first");
  clean();
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  docker("build", "-q", "-t", "aerofarm-server", fileURLToPath(new URL("../server/", import.meta.url)));
  docker("network", "create", NET);
  docker("network", "connect", NET, "aerofarm-tests-db");
});
// The long docker commands block everything else; without this, Node thinks there is nothing left to wait for.
const alive = setInterval(() => {}, 1000);
after(() => {
  clearInterval(alive);
  clean();
});

const run = (database, ...command) =>
  docker("run", "--rm", "--network", NET, ...env(database), "-v", `${SETTINGS.FILES_DIR}:/data/files`, "-v", `${WORK}:/backup`, "aerofarm-server", "node", ...command);

test("the backup is one encrypted file that says nothing without its password", () => {
  const said = run("aerofarm-tests-db", "src/backup.ts", "make", "/backup/farm.backup");
  assert.match(said, /Backup written/);
  const bytes = readFileSync(join(WORK, "farm.backup"));
  assert.ok(bytes.length > 100_000);
  for (const word of ["owner.one", "PGDMP", "photo/", "01055500101", "JFIF"]) assert.equal(bytes.includes(word), false, word);
});

test("a changed file or a wrong password is refused before anything is touched", () => {
  const bytes = readFileSync(join(WORK, "farm.backup"));
  bytes[bytes.length >> 1] ^= 1;
  writeFileSync(join(WORK, "changed.backup"), bytes);
  docker("run", "-d", "--name", "rescue-db", "--network", NET, "-e", "POSTGRES_PASSWORD=new-machine", "-e", "POSTGRES_DB=farm", "postgis/postgis:17-3.5");
  spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 9000)"]);
  assert.throws(() => run("rescue-db", "src/backup.ts", "restore", "/backup/changed.backup"), /password is wrong, or the file was damaged/);
});

test("an empty machine has everything again: rows, rules, logins and photos", async () => {
  const old = counts("aerofarm-tests-db");
  docker("volume", "create", "rescue-files");
  const url = "http://127.0.0.1:8791";
  const start = async (extra = {}) => {
    docker("run", "-d", "--name", "rescue-backend", "--network", NET, ...env("rescue-db", { WORKER: "off", ...extra }), "-v", "rescue-files:/data", "-v", `${WORK}:/backup`, "-p", "127.0.0.1:8791:8787", "aerofarm-server");
    await until(async () => (await get(`${url}/v1/health`)).ok, "the rescued backend");
  };
  try {
    // A server may start by itself on the empty database before anybody puts the backup back. That is still empty.
    await start();
    quiet("rm", "-f", "rescue-backend");
    const said = docker("run", "--rm", "--network", NET, ...env("rescue-db"), "-v", "rescue-files:/data", "-v", `${WORK}:/backup`, "aerofarm-server", "node", "src/backup.ts", "restore", "/backup/farm.backup");
    assert.match(said, /Restored: the database and [1-9]\d* files/);
    assert.deepEqual(counts("rescue-db"), old);
    await start({ RESTORE_FROM: "/backup/farm.backup" }); // people are in it now: the start leaves it alone
    assert.deepEqual(counts("rescue-db"), old);
    const { login } = connect({ url }, Error);
    assert.equal((await (await login("owner.one")).states()).length, 2); // the same passwords
    const admin = await login("admin.one");
    const [report] = await admin.reports();
    assert.ok((await admin.photo(report.photos[0])) > 1000);
    // Restoring once more over existing data is refused.
    assert.throws(() => docker("exec", "rescue-backend", "node", "src/backup.ts", "restore", "/backup/farm.backup"), /The database isn't empty/);
  } finally {
    quiet("rm", "-f", "rescue-backend");
    quiet("volume", "rm", "-f", "rescue-files");
  }
});

test("only who shows the right key can fetch the nightly backup", async () => {
  docker("volume", "create", "rescue-files2");
  try {
    docker("run", "-d", "--name", "rescue-backend", "--network", NET, ...env("aerofarm-tests-db"), "-v", "rescue-files2:/data", "-p", "127.0.0.1:8791:8787", "aerofarm-server");
    const url = "http://127.0.0.1:8791/v1/backup";
    await until(async () => (await get(url.replace("backup", "health"))).ok, "the backend");
    assert.equal((await fetch(url)).status, 404);
    assert.equal((await fetch(url, { headers: { "x-backup-key": "x".repeat(40) } })).status, 404);
    // The worker makes the first one by itself, a moment after the start.
    await until(async () => (await get(url, { "x-backup-key": KEY })).ok, "the first nightly backup");
    const bytes = Buffer.from(await (await fetch(url, { headers: { "x-backup-key": KEY } })).arrayBuffer());
    assert.equal(bytes.subarray(0, 4).toString(), "AFB1");
  } finally {
    quiet("rm", "-f", "rescue-backend");
    quiet("volume", "rm", "-f", "rescue-files2");
  }
});
