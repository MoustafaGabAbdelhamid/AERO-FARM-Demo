// The database. Every question of a person runs with that person's rights: the access rules in the
// database decide which rows exist for them. A forgotten check in this code can't show another farm.
import pg from "pg";

import { config } from "./config.ts";

// Days stay days ("2026-12-28"), times become ISO text, and numbers become numbers. Only here: the login
// has its own connections and needs real dates.
const READ: Record<number, (v: string) => unknown> = { 1082: (v) => v, 1184: (v) => new Date(v).toISOString(), 1700: Number, 20: Number };
const types = { getTypeParser: (kind: number, format?: "text" | "binary") => (format !== "binary" && READ[kind]) || pg.types.getTypeParser(kind, format as "text") };

export const pool = new pg.Pool({ connectionString: config.database, types: types as pg.CustomTypesConfig, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
pool.on("error", (e) => console.error("database connection lost:", e.message));

type Row = Record<string, any>;
export type Ask = <T extends Row = Row>(sql: string, values?: unknown[]) => Promise<T[]>;

const asker =
  (client: pg.ClientBase | pg.Pool): Ask =>
  async (sql, values) =>
    (await client.query(sql, values as any[])).rows;

/** The owner of the database: it skips the access rules. Only for logins, files and the worker. */
export const owner: Ask = asker(pool);

async function inTransaction<T>(start: string | null, person: string | null, work: (ask: Ask) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    if (person !== null) await client.query("select set_config('app.person', $1, true)", [person]);
    if (start) await client.query(start);
    const result = await work(asker(client));
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch((r: Error) => (broken = r));
    throw e;
  } finally {
    client.release(broken);
  }
}

/** Everything in `work` happens with this person's rights, completely or not at all. */
export const as = <T>(person: string, work: (ask: Ask) => Promise<T>): Promise<T> => inTransaction("set local role person", person, work);

/** Several changes as the owner, completely or not at all. */
export const together = <T>(work: (ask: Ask) => Promise<T>): Promise<T> => inTransaction(null, null, work);
