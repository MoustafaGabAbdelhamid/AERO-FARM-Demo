// The private folder: photos of reports and the farms' KML files. Nothing in it has an address of its
// own: the backend checks who is asking before it sends a file.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

import { config } from "./config.ts";
import { owner } from "./db.ts";

const ROOT = resolve(config.files);
const NAME = /^(photo|kml)\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)?$/;
export const MAX_PHOTO = 5 * 1024 * 1024;

function placeOf(kind: "photo" | "kml", path: string): string {
  const name = `${kind}/${path}`;
  const place = resolve(ROOT, name);
  if (!NAME.test(name) || name.includes("..") || !place.startsWith(ROOT + sep)) throw new Error("bad_request");
  return place;
}

/** What the first bytes say it is, whatever its name says. */
export function pictureType(bytes: Uint8Array): string | null {
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export async function saveFile(kind: "photo" | "kml", path: string, bytes: Uint8Array, type: string, person: string): Promise<void> {
  const place = placeOf(kind, path);
  await mkdir(dirname(place), { recursive: true });
  // Never over another file. One that is there without its line in the list is left from a try that broke off.
  const [known] = await owner("select 1 from private.files where path = $1", [path]);
  await writeFile(place, bytes, { flag: known ? "wx" : "w" });
  try {
    await owner("insert into private.files (path, kind, owner_id, bytes, type) values ($1, $2, $3, $4, $5)", [path, kind, person, bytes.length, type]);
  } catch (e) {
    await rm(place, { force: true });
    throw e;
  }
}

export async function readPhoto(path: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null> {
  const [file] = await owner("select type from private.files where path = $1 and kind = 'photo'", [path]);
  if (!file) return null;
  const bytes = await readFile(placeOf("photo", path)).catch(() => null);
  return bytes && { bytes: new Uint8Array(bytes), type: file.type };
}

export async function readKml(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const bytes = await readFile(placeOf("kml", path)).catch(() => null);
  return bytes && new Uint8Array(bytes);
}

export async function removeFiles(kind: "photo" | "kml", paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await owner("delete from private.files where kind = $1 and path = any($2)", [kind, paths]);
  await Promise.all(paths.map((p) => rm(placeOf(kind, p), { force: true }).catch(() => {}))); // one left behind is harmless
}
