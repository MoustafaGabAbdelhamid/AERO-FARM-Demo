// The throwaway copy of the server on this computer. There are two kinds:
//   supabase  today's server
//   ours      the new backend with plain PostgreSQL (SERVER=ours)
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as ours from "./copy-ours.mjs";
import * as supabase from "./copy-supabase.mjs";

const NOTE = fileURLToPath(new URL("../.copy.json", import.meta.url));
const KINDS = { supabase, ours };

export const wanted = process.env.SERVER ?? "ours";
if (!KINDS[wanted]) throw new Error(`SERVER must be ${Object.keys(KINDS).join(" or ")}`);

export const running = () => (existsSync(NOTE) ? JSON.parse(readFileSync(NOTE, "utf8")) : null);

export async function start() {
  const copy = await KINDS[wanted].start();
  writeFileSync(NOTE, JSON.stringify(copy, null, 2));
  return copy;
}

/** Removes the copy with everything in it. */
export async function remove() {
  await KINDS[running()?.kind ?? wanted].remove(running());
  rmSync(NOTE, { force: true });
}
