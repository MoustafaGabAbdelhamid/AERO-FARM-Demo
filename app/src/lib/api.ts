// The only file that talks to our backend. Phones need its address (EXPO_PUBLIC_API_URL); the website
// uses its own address and /api, so its login cookie belongs to one address only.
import { Platform } from "react-native";

import manifest from "../../app.json"; // not expo-constants: the build may keep an older version of it
import { savedLogin } from "./loginKey";
import { noteContact, noteOffline } from "./offline/online";

const WEB = Platform.OS === "web";
const address = process.env.EXPO_PUBLIC_API_URL ?? (WEB ? "/api" : undefined);
if (!address) throw new Error("EXPO_PUBLIC_API_URL is missing in .env.local");
const BASE = `${address.replace(/\/$/, "")}/v1`;

const HEADERS = {
  "x-aerofarm-version": manifest.expo.version,
  "x-aerofarm-client": WEB ? "web" : "phone",
};

// No answer for this long = the request failed (a phone connection can go silent without an error). The
// screens then try again by themselves, and offer "Try again" if that fails too.
const WAIT_MS = 12_000;
// These fail in silence, or say it themselves.
const QUIET = /^\/(login|logout|errors|push|me)\b|\/(place|check|border-check)$/;
const LONG_WAIT_MS = 180_000; // photos and farm files

/** What went wrong, in one word the screens can explain. status 0 = no connection. */
export class ApiError extends Error {
  readonly status: number;
  /** "changed": what somebody else saved in the meantime. */
  readonly now?: { value: unknown; by: string | null; byEn: string | null; at: string | null };
  constructor(status: number, word: string, now?: ApiError["now"]) {
    super(word);
    this.now = now;
    this.name = "ApiError";
    this.status = status;
  }
}
export const isOffline = (e: unknown) => e instanceof ApiError && e.status === 0;

let onLoggedOut: () => void = () => {};
/** Called when the backend no longer knows this login: it ended, or the password was changed. */
export function whenLoggedOut(tell: () => void) {
  onLoggedOut = tell;
}

let onTooOld: () => void = () => {};
/** Called when the backend no longer takes changes from this version. */
export function whenTooOld(tell: () => void) {
  onTooOld = tell;
}

async function headers(): Promise<Record<string, string>> {
  const key = (await savedLogin())?.key;
  return key ? { ...HEADERS, authorization: `Bearer ${key}` } : HEADERS;
}

let onNeedsInternet: () => void = () => {};
/** Called when a change that can't wait in the send queue finds no internet. */
export function whenItNeedsInternet(tell: () => void) {
  onNeedsInternet = tell;
}

type Options = { body?: unknown; bytes?: Uint8Array; long?: boolean; change?: string };

async function ask<T>(method: string, path: string, { body, bytes, long, change }: Options = {}): Promise<T> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), long || bytes ? LONG_WAIT_MS : WAIT_MS);
  let answer: Response;
  try {
    answer = await fetch(BASE + path, {
      method,
      headers: { ...(await headers()), ...(body !== undefined ? { "content-type": "application/json" } : bytes ? { "content-type": "application/octet-stream" } : {}), ...(change ? { "x-aerofarm-change": change } : {}) },
      body: body !== undefined ? JSON.stringify(body) : (bytes as BodyInit | undefined),
      credentials: "same-origin",
      signal: limit.signal,
    });
    noteContact();
    if (answer.ok) return (answer.status === 204 ? undefined : await answer.json()) as T;
  } catch {
    noteOffline();
    if (method !== "GET" && !change && !bytes && !QUIET.test(path)) onNeedsInternet();
    throw new ApiError(0, "offline");
  } finally {
    clearTimeout(timer);
  }
  const said = await answer.json().then((a: { error?: unknown; now?: ApiError["now"] }) => a, () => null);
  const word = typeof said?.error === "string" ? said.error : "server_error";
  if (answer.status === 401 && word === "log_in") onLoggedOut();
  if (answer.status === 426) onTooOld();
  throw new ApiError(answer.status, word, said?.now);
}

export const api = {
  get: <T>(path: string) => ask<T>("GET", path),
  post: <T = void>(path: string, body: unknown = {}, long = false) => ask<T>("POST", path, { body, long }),
  put: <T = void>(path: string, body: unknown) => ask<T>("PUT", path, { body }),
  patch: <T = void>(path: string, body: unknown) => ask<T>("PATCH", path, { body }),
  remove: <T = void>(path: string, body: unknown = {}, long = false) => ask<T>("DELETE", path, { body, long }),
  /** A change with a number: sent again after a lost answer, it counts once. */
  change: (method: string, path: string, body: unknown, number: string) => ask<unknown>(method, path, { body, change: number, long: true }),
  upload: <T>(path: string, bytes: Uint8Array) => ask<T>("PUT", path, { bytes }),
  /** A private file, for <Image>: the phone must show its key, the browser sends its cookie by itself. */
  text: async (path: string) => {
    const answer = await fetch(BASE + path, { headers: await headers(), credentials: "same-origin" }).catch(() => null);
    if (!answer) throw new ApiError(0, "offline");
    if (!answer.ok) throw new ApiError(answer.status, "not_found");
    return answer.text();
  },
  file: async (path: string) => ({ uri: BASE + path, headers: await headers() }),
};
