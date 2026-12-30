// Errors of the apps and the backend, in one place (upkeep.errors). A text is cleaned before it is kept:
// no names, numbers, places, ids or anything a person typed.
import { owner } from "./db.ts";

export type Source = "backend" | "worker" | "web" | "phone";

export function clean(text: string): string {
  return text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/\S+@\S+/g, "<mail>")
    .replace(/https?:\/\/\S+/g, "<address>")
    .replace(/(["'`“«]).*?["'`”»]/g, "<text>")
    .replace(/[\u0600-\u06ff]+(\s+[\u0600-\u06ff]+)*/g, "<text>") // names are written in Arabic
    .replace(/\(([^)]*)\)=\(([^)]*)\)/g, "($1)=<value>") // Key (username)=(…)
    .replace(/-?\d+\.\d+/g, "<number>")
    .replace(/\d{3,}/g, "<number>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** Never makes a second problem out of the first. */
export async function keepError(source: Source, what: unknown, place = "", version = ""): Promise<void> {
  const text = clean(what instanceof Error ? `${what.name}: ${what.message}` : String(what)) || "unknown";
  await owner(
    `insert into upkeep.errors (source, version, what, place)
     select $1, $2, $3, $4 where (select count(*) from upkeep.errors where first_at > now() - interval '1 day') < 500 or exists (select 1 from upkeep.errors where source = $1 and version = $2 and what = $3 and place = $4)
     on conflict (source, version, what, place) do update set times = upkeep.errors.times + 1, last_at = now()`,
    [source, version.replace(/[^\w.+-]/g, "").slice(0, 30), text, clean(place).slice(0, 100)],
  ).catch((e) => console.error("an error couldn't be kept:", (e as Error).message));
}
