// The backup: the whole database and all private files in one encrypted file. Whoever stores it can't read
// it without the password.
//   npm run backup make <file>       npm run backup restore <file>     (into an empty database)
//
// The file: "AFB1", 16 bytes salt, 12 bytes start value, the encrypted content, 16 bytes proof (AES-256-GCM).
// The content: parts of [name length, name, content length, content]; the database is the part "database".
import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { config } from "./config.ts";
import { owner, pool } from "./db.ts";

const MARK = Buffer.from("AFB1");
const keyOf = (password: string, salt: Buffer) => scryptSync(password, salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 });
const passwordOf = () => {
  const password = process.env.BACKUP_PASSWORD ?? "";
  if (password.length < 12) throw new Error("BACKUP_PASSWORD is missing or shorter than 12 characters");
  return password;
};

const run = (program: string, args: string[]) =>
  new Promise<void>((done, fail) => {
    const p = spawn(program, args, { stdio: ["ignore", "inherit", "inherit"] });
    p.on("error", fail);
    p.on("exit", (code) => (code === 0 ? done() : fail(new Error(`${program} stopped with ${code}`))));
  });

async function filesIn(folder: string): Promise<string[]> {
  const list = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  return list.filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
}

const number = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

async function* contentOf(dump: string): AsyncGenerator<Buffer> {
  const parts = [["database", dump], ...(await filesIn(config.files)).map((f) => [relative(config.files, f).split(sep).join("/"), f])] as [string, string][];
  for (const [name, path] of parts) {
    const { size } = await stat(path);
    yield number(Buffer.byteLength(name));
    yield Buffer.from(name);
    yield number(size);
    yield* createReadStream(path) as AsyncIterable<Buffer>;
  }
}

/** Writes the encrypted backup and remembers when it was made. */
export async function makeBackup(to: string): Promise<{ bytes: number }> {
  const password = passwordOf();
  await mkdir(dirname(resolve(to)), { recursive: true });
  const dump = `${to}.database`;
  const half = `${to}.half`;
  try {
    await run("pg_dump", ["--format=custom", "--compress=6", `--file=${dump}`, config.database]);
    const [salt, start] = [randomBytes(16), randomBytes(12)];
    const cipher = createCipheriv("aes-256-gcm", keyOf(password, salt), start);
    await pipeline(
      Readable.from(
        (async function* () {
          yield Buffer.concat([MARK, salt, start]);
          for await (const piece of contentOf(dump)) yield cipher.update(piece);
          yield cipher.final();
          yield cipher.getAuthTag();
        })(),
      ),
      createWriteStream(half),
    );
    await rename(half, to); // never a half file under the real name
  } finally {
    await rm(dump, { force: true });
    await rm(half, { force: true });
  }
  const { size } = await stat(to);
  await owner("insert into upkeep.backups (bytes) values ($1)", [size]);
  return { bytes: size };
}

/** Nobody can log in: a new database, maybe with the tables of a server that has just started. */
export async function nobodyYet(): Promise<boolean> {
  const [{ made } = { made: false }] = await owner(`select to_regclass('login."user"') is not null as made`);
  if (!made) return true;
  const [{ people } = { people: 1 }] = await owner(`select (select count(*) from login."user")::int + (select count(*) from public.farms)::int as people`);
  return people === 0;
}

/** Puts a backup back. The database must be empty: it never overwrites anything. */
export async function restoreBackup(from: string): Promise<{ files: number }> {
  const file = await open(from);
  const { size } = await file.stat();
  const head = Buffer.alloc(32);
  await file.read(head, 0, 32, 0);
  const proof = Buffer.alloc(16);
  await file.read(proof, 0, 16, size - 16);
  await file.close();
  if (!head.subarray(0, 4).equals(MARK)) throw new Error("This isn't a backup of AERO-FARM");
  if (!(await nobodyYet())) throw new Error("The database isn't empty");
  const plain = `${from}.open`;
  const key = keyOf(passwordOf(), head.subarray(4, 20));
  const decipher = createDecipheriv("aes-256-gcm", key, head.subarray(20, 32));
  decipher.setAuthTag(proof);
  try {
    // Everything is checked before anything is used: a changed file or a wrong password stops here.
    await pipeline(createReadStream(from, { start: 32, end: size - 17 }), decipher, createWriteStream(plain)).catch(() => {
      throw new Error("The password is wrong, or the file was damaged");
    });
    const content = await open(plain);
    const total = (await content.stat()).size;
    let at = 0;
    let files = 0;
    const read = async (length: number) => {
      const b = Buffer.alloc(length);
      await content.read(b, 0, length, at);
      at += length;
      return b;
    };
    const root = resolve(config.files);
    while (at < total) {
      const name = (await read(Number((await read(8)).readBigUInt64BE()))).toString();
      const length = Number((await read(8)).readBigUInt64BE());
      const target = name === "database" ? `${plain}.database` : resolve(root, name);
      if (name !== "database" && !target.startsWith(root + sep)) throw new Error("The backup holds a strange file name");
      await mkdir(dirname(target), { recursive: true });
      if (length > 0) await pipeline(createReadStream(plain, { start: at, end: at + length - 1 }), createWriteStream(target));
      else await (await open(target, "w")).close();
      at += length;
      if (name !== "database") files++;
    }
    await content.close();
    // The role isn't part of a backup, and the image brings its own map functions. A server that started on
    // the empty database has made its tables already: they go too, there is nothing in them.
    await owner(`do $$ begin
      drop schema if exists login, private, upkeep cascade; drop schema public cascade; create schema public;
      if not exists (select 1 from pg_roles where rolname = 'person') then create role person nologin; end if;
      drop extension if exists postgis_tiger_geocoder, postgis_topology, fuzzystrmatch cascade; drop extension if exists postgis cascade;
      drop schema if exists tiger, tiger_data, topology cascade; end $$`);
    await run("pg_restore", ["--exit-on-error", "--no-owner", "--clean", "--if-exists", `--dbname=${config.database}`, `${plain}.database`]);
    return { files };
  } finally {
    await rm(plain, { force: true });
    await rm(`${plain}.database`, { force: true });
  }
}

const KEEP = 3; // here; the second place keeps more
const nightly = async () => (await readdir(config.backups).catch(() => [] as string[])).filter((f) => /^aerofarm-[\d-]+\.backup$/.test(f)).sort();

/** Every night, if there is a password for it. The oldest ones go. */
export async function nightlyBackup(now = new Date()): Promise<void> {
  if (!process.env.BACKUP_PASSWORD) return;
  await makeBackup(join(config.backups, `aerofarm-${now.toISOString().slice(0, 10)}.backup`));
  for (const old of (await nightly()).slice(0, -KEEP)) await rm(join(config.backups, old), { force: true });
}

export async function newestBackup(): Promise<{ name: string; path: string; bytes: number } | null> {
  const name = (await nightly()).at(-1);
  if (!name) return null;
  const path = join(config.backups, name);
  return { name, path, bytes: (await stat(path)).size };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, file] = process.argv.slice(2);
  if (!file || !["make", "restore"].includes(what ?? "")) {
    console.error("Use: npm run backup make <file>   or   npm run backup restore <file>");
    process.exit(1);
  }
  if (what === "make") console.log(`Backup written: ${((await makeBackup(file)).bytes / 1e6).toFixed(1)} MB`);
  else console.log(`Restored: the database and ${(await restoreBackup(file)).files} files`);
  await pool.end();
  process.exit(0);
}
