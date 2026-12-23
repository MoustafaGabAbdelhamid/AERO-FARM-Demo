// The one Supabase client for the whole app.
// Keys come from .env.local (git-ignored). Only the PUBLISHABLE key belongs in the app:
// every table is protected by row-level security, so the key alone shows nothing.
import "react-native-url-polyfill/auto";
import "./storageSetup"; // gives React Native a localStorage to keep the login in

import { createClient } from "@supabase/supabase-js";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error("Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local");
}

// No answer for this long = the request failed (a phone connection can go silent without an
// error). The screens then try again by themselves, and offer "Try again" if that fails too.
const WAIT_MS = 8_000;
const LONG_WAIT_MS = 120_000; // files, and the server functions (reading satellite pictures)

function fetchWithLimit(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const slow = address.includes("/functions/v1/") || address.includes("/storage/v1/");
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), slow ? LONG_WAIT_MS : WAIT_MS);
  init?.signal?.addEventListener("abort", () => limit.abort());
  return fetch(input, { ...init, signal: limit.signal }).finally(() => clearTimeout(timer));
}

export const supabase = createClient(url, key, {
  global: { fetch: fetchWithLimit },
  auth: {
    storage: typeof localStorage === "undefined" ? undefined : localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
