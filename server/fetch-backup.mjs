// The second place of the backups: fetches the newest one from the server to this computer.
//   npm run fetch-backup            the newest nightly backup
//   npm run fetch-backup -- now     makes one first
// Settings in .env.release (never in the repository): BACKEND_URL, BACKUP_KEY, BACKUPS_TO (a folder).
// The file is encrypted: it is of no use without BACKUP_PASSWORD. The newest 30 are kept, and the first of each
// month for a year, so that a mistake found late can still be undone.
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const KEEP_NEWEST = 30;
const KEEP_MONTHS = 12;

export async function fetchBackup({ now = false } = {}) {
  process.loadEnvFile(new URL(".env.release", import.meta.url));
  const { BACKEND_URL, BACKUP_KEY, BACKUPS_TO } = process.env;
  if (!BACKEND_URL || !BACKUP_KEY || !BACKUPS_TO) throw new Error("BACKEND_URL, BACKUP_KEY and BACKUPS_TO are needed in server/.env.release");
  const ask = async (path, method = "GET") => {
    const r = await fetch(`${BACKEND_URL}/v1/backup${path}`, { method, headers: { "x-backup-key": BACKUP_KEY } });
    if (!r.ok) throw new Error(`The server answered ${r.status} for /backup${path}`);
    return r;
  };
  if (now) await ask("/now", "POST");
  const answer = await ask("");
  const size = Number(answer.headers.get("content-length"));
  // The time is in the name: two backups of one day are two files.
  const name = answer.headers.get("content-disposition").match(/aerofarm-[\d-]+/)[0];
  const target = join(BACKUPS_TO, `${name}-${new Date().toISOString().slice(11, 16).replace(":", "")}.backup`);
  await mkdir(BACKUPS_TO, { recursive: true });
  await pipeline(Readable.fromWeb(answer.body), createWriteStream(`${target}.part`));
  if ((await stat(`${target}.part`)).size !== size) throw new Error("The backup didn't arrive completely");
  await rename(`${target}.part`, target);
  await ask("/kept", "POST"); // now the server knows that it is in two places
  const all = (await readdir(BACKUPS_TO)).filter((f) => /^aerofarm-\d{4}-\d\d-\d\d-\d{4}\.backup$/.test(f)).sort().reverse();
  const months = new Map();
  for (const f of all) months.set(f.slice(9, 16), f); // the oldest of each month stays last
  const monthly = new Set([...months.values()].slice(0, KEEP_MONTHS));
  for (const f of all.slice(KEEP_NEWEST)) if (!monthly.has(f)) await rm(join(BACKUPS_TO, f));
  return { file: target, size };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { file, size } = await fetchBackup({ now: process.argv[2] === "now" });
  console.log(`${file} (${(size / 1e6).toFixed(1)} MB)`);
}
