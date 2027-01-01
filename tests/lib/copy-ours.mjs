// The new backend with an empty database, both only on this computer: PostgreSQL with PostGIS in Docker,
// the backend as a program beside it, and a folder for the files.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { openSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "aerofarm-tests-db";
const IMAGE = "postgis/postgis:17-3.5";
const PORTS = { database: 5545, backend: 8790 };
const FILES = join(tmpdir(), "aerofarm-tests-files");
export const LOG = join(tmpdir(), "aerofarm-tests-backend.log");
// BACKEND_TO_TEST: another backend than the one beside these tests (see old-app.mjs).
const SERVER = process.env.BACKEND_TO_TEST ?? fileURLToPath(new URL("../../server/", import.meta.url));

const docker = (...args) => {
  const r = spawnSync("docker", args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`docker ${args[0]} failed:\n${r.stderr}`);
  return r.stdout;
};
export const SETTINGS = {
  DATABASE_URL: `postgres://postgres:only-for-tests@127.0.0.1:${PORTS.database}/farm`,
  LOGIN_SECRET: "only-for-tests-only-for-tests-only-for-tests",
  FILES_DIR: FILES,
  HTTPS: "off",
  WORKER: process.env.WORKER ?? "off",
  HOST: process.env.PHONES ? "0.0.0.0" : "127.0.0.1", // PHONES=1: phones on the same Wi-Fi can use it (npm run phones)
  PORT: String(PORTS.backend),
};

async function until(ready, what, seconds = 60) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await ready()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${what} didn't start. See ${LOG}`);
}

/** SQL as the owner of the database. */
export const sql = (text) => execFileSync("docker", ["exec", "-i", NAME, "psql", "-U", "postgres", "-d", "farm", "-v", "ON_ERROR_STOP=1", "-qAt"], { input: text, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** Starts the backend, also again after it was stopped. */
export async function startBackend() {
  const log = openSync(LOG, "a");
  const child = spawn(process.execPath, ["src/main.ts"], { cwd: SERVER, env: { ...process.env, ...SETTINGS }, detached: true, stdio: ["ignore", log, log], windowsHide: true });
  child.unref();
  await until(() => fetch(`http://127.0.0.1:${PORTS.backend}/v1/health`).then((r) => r.ok, () => false), "The backend");
  return child.pid;
}

export async function start() {
  rmSync(LOG, { force: true });
  docker("run", "-d", "--name", NAME, "-e", "POSTGRES_PASSWORD=only-for-tests", "-e", "POSTGRES_DB=farm", "-p", `127.0.0.1:${PORTS.database}:5432`, IMAGE);
  // The image starts twice: only the second time does it listen on the network.
  await until(() => spawnSync("docker", ["exec", NAME, "psql", "-h", "127.0.0.1", "-U", "postgres", "-d", "farm", "-c", "select 1"], { env: { ...process.env, PGPASSWORD: "x" } }).status === 0, "The database");
  return { kind: "ours", url: `http://127.0.0.1:${PORTS.backend}`, pid: await startBackend() };
}

export async function remove(copy) {
  if (copy?.pid)
    try {
      process.kill(copy.pid);
    } catch {} // already stopped
  spawnSync("docker", ["rm", "-f", "-v", NAME]);
  rmSync(FILES, { recursive: true, force: true });
}
