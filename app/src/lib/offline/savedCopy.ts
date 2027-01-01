// The saved copy: what the person's pages showed last, kept on the phone so that they open without internet.
// It belongs to one person and goes at logout.
import type { Query, QueryClient, QueryKey } from "@tanstack/react-query";

import type { Field } from "@/features/fields/types";

import { lastContact, setLastContact } from "./online";
import { safe } from "./safe";

type Saved = { key: QueryKey; data: unknown; at: number };
const NAME = "copy.";
const CONTACT = "contact";

// By the first word of the query's name. What isn't here is never kept: photos, keys, numbers to call.
const KEPT = new Set(["profile", "fields", "requests", "inspections", "alerts", "crops", "suggestions", "parcelOwners", "ownerActions", "admin", "farmPicture"]);
const NEVER = new Set(["borderCheck", "pictureJob", "archiveInfo", "problems", "canVisit", "warnings", "activity", "suggestionHealth"]); // under "admin"

function mayKeep({ queryKey: k }: Query): boolean {
  if (!KEPT.has(String(k[0]))) return false;
  if (k[0] === "admin" && NEVER.has(String(k[1]))) return false;
  // The squares of an older week stay on the server: 13 weeks of them would fill the phone.
  return !(k[0] === "fields" && k[2] === "squares" && k[3] !== "latest");
}

/** Phone numbers are never kept. */
const withoutNumbers = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutNumbers);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "phone" ? null : withoutNumbers(v)]));
  return value;
};

const nameOf = (key: QueryKey) => NAME + JSON.stringify(key);

// The admin doesn't see crop health (ADR 0006): what an older version of the app kept of it leaves the phone.
const isHealth = (k: QueryKey) => k[0] === "ownerActions" || k[0] === "alerts" || (k[0] === "fields" && k.length > 2); // squares and weeks
const NONE = { today: "noData", nextWeek: "noData", inTwoWeeks: "noData" } as const;
const noState = (f: Field): Field => ({ ...f, status: NONE, problems: { today: undefined, nextWeek: undefined, inTwoWeeks: undefined }, health: undefined, worse: undefined, clouds: false, updatedAt: "" });
const withoutStates = (value: unknown): unknown => (Array.isArray(value) ? value.map(noState) : value && noState(value as Field));

/** A person who was switched off keeps nothing. */
const switchedOff = (qc: QueryClient) => qc.getQueriesData<{ is_active?: boolean } | null>({ queryKey: ["profile"] }).some(([, p]) => p?.is_active === false);

/** Keeps every answer from now on. Answers how to stop. */
export function keepCopy(queryClient: QueryClient): () => void {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const stop = queryClient.getQueryCache().subscribe((e) => {
    if (e.type !== "updated" || e.action.type !== "success" || !mayKeep(e.query)) return;
    const { queryKey, state } = e.query;
    const name = nameOf(queryKey);
    clearTimeout(waiting.get(name));
    waiting.set(
      name,
      setTimeout(() => {
        waiting.delete(name);
        if (queryKey[0] !== "profile" && switchedOff(queryClient)) return;
        void safe.put(name, { key: queryKey, data: withoutNumbers(state.data), at: state.dataUpdatedAt } satisfies Saved);
        if (lastContact()) void safe.put(CONTACT, lastContact());
      }, 300),
    );
  });
  return () => {
    stop();
    waiting.forEach(clearTimeout);
  };
}

/** Puts the saved copy back, before the first page is drawn. */
export async function restoreCopy(queryClient: QueryClient): Promise<void> {
  const all = await Promise.all(safe.names(NAME).map(async (name) => ({ name, saved: await safe.get<Saved>(name) })));
  const admin = all.some((a) => a.saved?.key[0] === "profile" && (a.saved.data as { role?: string } | null)?.role === "admin");
  for (const { name, saved } of all) {
    if (!saved) continue;
    if (admin && isHealth(saved.key)) {
      void safe.remove(name);
      continue;
    }
    let { data } = saved;
    if (admin && saved.key[0] === "fields") {
      data = withoutStates(data);
      void safe.put(name, { ...saved, data } satisfies Saved);
    }
    if (queryClient.getQueryData(saved.key) === undefined) queryClient.setQueryData(saved.key, data, { updatedAt: saved.at });
  }
  const contact = await safe.get<number>(CONTACT);
  if (contact && !lastContact()) setLastContact(contact);
}
