// The API, version 1. It only grows: nothing in it is removed or renamed, so older apps keep working.
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import { newestBackup, nightlyBackup } from "./backup.ts";
import { config } from "./config.ts";
import { owner } from "./db.ts";
import { keepError } from "./errors.ts";
import { addressOf, answerOf, bodyOf, Changed, id, loggedIn, no, type App } from "./http.ts";
import { logIn, logOut } from "./login.ts";
import { admin } from "./routes-admin.ts";
import { everyone, meOf } from "./routes-everyone.ts";

export const app = new Hono<App>().basePath("/v1");

app.use(secureHeaders());
app.use(async (c, next) => {
  c.header("cache-control", "no-store");
  await next();
});
app.use("/admin/farms/*", bodyLimit({ maxSize: 25 * 1024 * 1024, onError: () => no(413, "too_big") }));
app.use(async (c, next) => (/\/v1\/(admin\/farms(\/check)?|requests\/[^/]+\/photos\/[^/]+)$/.test(c.req.path) ? next() : bodyLimit({ maxSize: 512 * 1024, onError: () => no(413, "too_big") })(c, next)));

app.onError((e, c) => {
  const { status, error } = answerOf(e);
  if (e instanceof Changed) return c.json({ error: "changed", now: e.now }, 409);
  if (status === 500) {
    console.error(c.req.method, c.req.path, e);
    void keepError("backend", e, `${c.req.method} ${c.req.path}`);
  }
  return c.json({ error }, status);
});
app.notFound((c) => c.json({ error: "not_found" }, 404));

/** Is the backend up, and does it reach its database? */
app.get("/health", async (c) => {
  await owner("select 1");
  return c.json({ ok: true });
});

/** An app tells what went wrong in it. Also before a login: that can be the thing that fails. */
app.post("/errors", async (c) => {
  const b = await bodyOf(c);
  await keepError(c.req.header("x-aerofarm-client") === "phone" ? "phone" : "web", b.text("what", 2000), b.textOrNull("place", 200) ?? "", c.req.header("x-aerofarm-version") ?? "");
  return c.body(null, 204);
});

/** The newest nightly backup, for the second place that keeps it. It is encrypted. */
app.get("/backup", async (c) => {
  const key = c.req.header("x-backup-key") ?? "";
  const right = config.backupKey ?? "";
  if (!right || key.length !== right.length || !timingSafeEqual(Buffer.from(key), Buffer.from(right))) no(404, "not_found");
  const file = await newestBackup();
  if (!file) no(404, "no_backup");
  c.header("content-type", "application/octet-stream");
  c.header("content-length", String(file.bytes));
  c.header("content-disposition", `attachment; filename="${file.name}"`);
  return c.body(Readable.toWeb(createReadStream(file.path)) as ReadableStream);
});
/** Makes a backup now: before a release, and before anything is moved. */
app.post("/backup/now", async (c) => {
  if (!config.backupKey || c.req.header("x-backup-key") !== config.backupKey) no(404, "not_found");
  await nightlyBackup();
  const file = await newestBackup();
  return file ? c.json({ name: file.name, bytes: file.bytes }) : no(409, "no_password");
});
/** The second place says that it has it. */
app.post("/backup/kept", async (c) => {
  if (!config.backupKey || c.req.header("x-backup-key") !== config.backupKey) no(404, "not_found");
  await owner("update upkeep.backups set fetched_at = now() where made_at = (select max(made_at) from upkeep.backups)");
  return c.body(null, 204);
});

app.post("/login", async (c) => {
  if (!c.req.header("x-aerofarm-version")) no(400, "bad_request");
  const b = await bodyOf(c);
  const result = await logIn(b.text("username", 100), b.text("password", 200), { address: addressOf(c), headers: c.req.raw.headers });
  if (!result.ok) no(result.why === "too_many_tries" ? 429 : 401, result.why);
  const person = await meOf(result.person);
  await owner("update public.profiles set last_login_at = now() where id = $1", [result.person]);
  // The phone keeps a key in its secure storage; the browser gets a cookie that scripts can't read.
  if (c.req.header("x-aerofarm-client") === "phone") return c.json({ id: result.person, person, key: result.token });
  for (const cookie of result.cookie) c.header("set-cookie", cookie, { append: true });
  return c.json({ id: result.person, person });
});

app.post("/logout", async (c) => {
  for (const cookie of await logOut(c.req.raw.headers).catch(() => [])) c.header("set-cookie", cookie, { append: true });
  return c.body(null, 204);
});

// ---- A sensor box sends its readings -----------------------------------------------------------------
//   POST /v1/readings   x-device-key: <the box's own key>
//   one reading:  { "soil_moisture_pct": 31.5, "air_temp_c": 24.1, "air_humidity_pct": 55, "battery_v": 3.9 }
//   or several:   { "readings": [ { "measured_at": "2026-12-22T08:00:00Z", "soil_moisture_pct": 30 }, ... ] }
// Every value is optional, but one is needed. A time more than 5 minutes ahead or older than 7 days
// becomes "now": the clock of a box can be wrong.
const RANGES: Record<string, [number, number]> = { soil_moisture_pct: [0, 100], air_temp_c: [-40, 80], air_humidity_pct: [0, 100], battery_v: [0, 10] };

function cleanTime(value: unknown, now: number): string {
  const t = typeof value === "string" ? Date.parse(value) : NaN;
  return new Date(t <= now + 5 * 60_000 && t >= now - 7 * 86_400_000 ? t : now).toISOString();
}

// A box that went wrong must not fill the disk: 600 readings in an hour are far more than any box needs.
const MOST_AN_HOUR = 600;
const received = new Map<string, { since: number; count: number }>();
function tooOften(box: string, readings: number, now: number): boolean {
  const r = received.get(box);
  if (!r || now - r.since > 3_600_000) received.set(box, { since: now, count: readings });
  else r.count += readings;
  return received.get(box)!.count > MOST_AN_HOUR;
}

app.post("/readings", async (c) => {
  const key = c.req.header("x-device-key")?.trim() ?? "";
  if (!/^dev_[0-9a-f]{40}$/.test(key)) no(401, "bad_device_key");
  const b = await bodyOf(c);
  const list = b.has("readings") ? b.list("readings", 10_000) : [await c.req.json()];
  if (list.length === 0) no(400, "bad_request");
  if (list.length > 100) no(413, "too_many");
  const [box] = await owner("select id from public.devices where key_hash = $1 and is_active", [createHash("sha256").update(key).digest("hex")]);
  if (!box) no(401, "bad_device_key");
  const now = Date.now();
  if (tooOften(box.id, list.length, now)) no(429, "too_often");
  const rows = list.map((item) => {
    if (!item || typeof item !== "object") no(400, "bad_request");
    const r = item as Record<string, unknown>;
    const row: Record<string, unknown> = { measured_at: cleanTime(r.measured_at, now) };
    for (const [field, [low, high]] of Object.entries(RANGES)) {
      const v = r[field];
      if (v == null) continue;
      if (typeof v !== "number" || !(v >= low && v <= high)) no(400, "bad_request");
      row[field] = v;
    }
    if (Object.keys(row).length < 2) no(400, "bad_request");
    return row;
  });
  await owner(
    `insert into public.sensor_readings (device_id, measured_at, soil_moisture_pct, air_temp_c, air_humidity_pct, battery_v)
     select $1, x.measured_at, x.soil_moisture_pct, x.air_temp_c, x.air_humidity_pct, x.battery_v
     from jsonb_to_recordset($2::jsonb) as x(measured_at timestamptz, soil_moisture_pct real, air_temp_c real, air_humidity_pct real, battery_v real)`,
    [box.id, JSON.stringify(rows)],
  );
  return c.json({ saved: rows.length });
});

// ---- Everything below is only for somebody who is logged in --------------------------------------------
app.use(loggedIn);

/** A change with a number is done once: sent again after a lost answer, it gets the first answer. */
app.use(async (c, next) => {
  const number = c.req.method === "GET" ? null : c.req.header("x-aerofarm-change");
  if (!number) return next();
  const [done] = await owner("select status, answer from upkeep.changes where id = $1 and person = $2", [id(number), c.var.person]);
  if (done) return done.answer === null ? c.body(null, done.status) : c.json(done.answer, done.status);
  await next();
  if (c.res.status >= 300) return;
  const answer = c.res.status === 204 ? null : await c.res.clone().json().catch(() => null);
  await owner("insert into upkeep.changes (id, person, status, answer) values ($1, $2, $3, $4::jsonb) on conflict do nothing", [number, c.var.person, c.res.status, answer === null ? null : JSON.stringify(answer)]);
});
app.route("/admin", admin);
app.route("/", everyone);
