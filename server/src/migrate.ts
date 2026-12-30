// Brings the database up to date: runs every file in db/ that hasn't run yet, in order.
import { readdir, readFile } from "node:fs/promises";

import { pool } from "./db.ts";

const FOLDER = new URL("../db/", import.meta.url);

export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock(20261230)"); // two servers starting together: one waits
    await client.query("create schema if not exists upkeep");
    await client.query("create table if not exists upkeep.done (name text primary key, ran_at timestamptz not null default now())");
    const done = new Set((await client.query("select name from upkeep.done")).rows.map((r) => r.name));
    for (const name of (await readdir(FOLDER)).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      await client.query("begin");
      try {
        await client.query(await readFile(new URL(name, FOLDER), "utf8"));
        await client.query("insert into upkeep.done (name) values ($1)", [name]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw new Error(`${name}: ${(e as Error).message}`, { cause: e });
      }
      console.log(`database: ${name}`);
    }
  } finally {
    await client.query("select pg_advisory_unlock(20261230)").catch(() => {});
    client.release(true); // the files change settings of the connection
  }
}
