// The throwaway copy of the server on this computer: the backend with an empty database (see copy-ours.mjs).
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as ours from "./copy-ours.mjs";

const NOTE = fileURLToPath(new URL("../.copy.json", import.meta.url));

export const running = () => (existsSync(NOTE) ? JSON.parse(readFileSync(NOTE, "utf8")) : null);

export async function start() {
  const copy = { kind: "ours", ...(await ours.start()) };
  writeFileSync(NOTE, JSON.stringify(copy, null, 2));
  return copy;
}

/** Removes the copy with everything in it. */
export async function remove() {
  await ours.remove(running());
  rmSync(NOTE, { force: true });
}
