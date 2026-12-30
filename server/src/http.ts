// What every address of the API shares: who is asking, clear errors, and checked input.
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";

import { config } from "./config.ts";
import { whoIs } from "./login.ts";

const parts = (v: string) => v.split(".").map((n) => Number.parseInt(n, 10) || 0);
/** Is version a older than b? ("2.10.0" is newer than "2.9.1") */
export const older = (a: string, b: string): boolean => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};

export type App = { Variables: { person: string } };

/** Somebody else changed the same thing in the meantime. The person gets both values and chooses. */
export class Changed extends Error {
  readonly now: { value: unknown; by: string | null; byEn: string | null; at: string | null };
  constructor(now: Changed["now"]) {
    super("changed");
    this.now = now;
  }
}

/** A time from a phone. A wrong clock can't put it in the future. */
export function time(v: string): string {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(Math.min(t, Date.now())).toISOString() : no(400, "bad_request");
}

/** Stops here, with a short word that the app knows how to explain. */
export function no(status: 400 | 401 | 403 | 404 | 409 | 413 | 426 | 429, word: string): never {
  throw new HTTPException(status, { message: word });
}

export const addressOf = (c: Context): string | null => c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || (getConnInfo(c).remote.address ?? null);

/** Only somebody who is logged in goes on. */
export const loggedIn = createMiddleware<App>(async (c, next) => {
  const who = await whoIs(c.req.raw.headers);
  if (!who) no(401, "log_in");
  // Another website can make a browser send its cookie, but it can't add this header.
  const version = c.req.header("x-aerofarm-version");
  if (c.req.method !== "GET" && !version) no(400, "bad_request");
  // An old app still shows everything, but what it sends might be wrong by now.
  if (c.req.method !== "GET" && older(version!, config.lowestVersion)) no(426, "update_needed");
  c.set("person", who.id);
  await next();
  for (const cookie of who.cookie) c.header("set-cookie", cookie, { append: true }); // renewed with use
});

/** What the database says, as an answer of the API. */
export function answerOf(e: unknown): { status: 400 | 401 | 403 | 404 | 409 | 413 | 426 | 429 | 500; error: string } {
  if (e instanceof HTTPException) return { status: e.status as 400, error: e.message || "bad_request" };
  const { code = "", message = "" } = e as { code?: string; message?: string };
  if (code === "42501") return { status: 403, error: "not_allowed" }; // no right, or an access rule says no
  if (code === "P0001" || code === "23514") {
    if (/^[a-z_]+$/.test(message)) return { status: 400, error: message }; // our own words
    return { status: 400, error: /too big/.test(message) ? "bad_shape" : /Too many parcels/.test(message) ? "too_many_parcels" : "bad_request" };
  }
  if (code === "P0002") return { status: 404, error: "not_found" };
  if (code === "23505") return { status: 409, error: "exists" };
  if (/^(22|23)/.test(code)) return { status: 400, error: "bad_request" };
  if (message === "username_taken") return { status: 409, error: message };
  if (message === "not_found") return { status: 404, error: message };
  if (message === "bad_request") return { status: 400, error: message };
  return { status: 500, error: "server_error" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const id = (v: unknown): string => (typeof v === "string" && UUID.test(v) ? v : no(400, "bad_request"));

/** The body as an object, and its parts with their kind checked. */
export async function bodyOf(c: Context) {
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) no(400, "bad_request");
  const b = body as Record<string, unknown>;
  return {
    has: (k: string) => b[k] !== undefined,
    raw: (k: string) => b[k],
    text: (k: string, max = 300): string => (typeof b[k] === "string" && b[k].length <= max ? b[k] : no(400, "bad_request")),
    textOrNull: (k: string, max = 300): string | null => (b[k] == null || b[k] === "" ? null : typeof b[k] === "string" && b[k].length <= max ? b[k] : no(400, "bad_request")),
    number: (k: string): number => (typeof b[k] === "number" && Number.isFinite(b[k]) ? b[k] : no(400, "bad_request")),
    numberOrNull: (k: string): number | null => (b[k] == null ? null : typeof b[k] === "number" && Number.isFinite(b[k]) ? b[k] : no(400, "bad_request")),
    yes: (k: string): boolean => (typeof b[k] === "boolean" ? b[k] : no(400, "bad_request")),
    id: (k: string): string => id(b[k]),
    list: (k: string, max = 1000): unknown[] => (Array.isArray(b[k]) && b[k].length <= max ? b[k] : no(400, "bad_request")),
  };
}

/** The database changes nothing when an access rule hides the row: then the answer is no. */
export function changed<T>(rows: T[]): T {
  const [row] = rows;
  return row === undefined ? no(403, "not_allowed") : row;
}
