// The send queue: changes made on this phone that the backend doesn't have yet. They are sent in the order they
// were made. Each has a number, so sending one twice changes nothing. A refused change stays here with its
// reason until the person throws it away.
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { api, ApiError } from "@/lib/api";
import { newNumber } from "@/lib/number";
import { patches } from "./patches";
import { OFFLINE } from "./mode";
import { photoStore } from "./photoStore";
import { safe } from "./safe";

export type Kind =
  | "alert"
  | "report"
  | "review"
  | "crop"
  | "parcel"
  | "farm"
  | "ask"
  | "cancel"
  | "photos"
  | "suggest"
  | "suggestion"
  | "cropUndo";
/** What somebody else saved in the meantime. */
export type Theirs = { value: unknown; by: string | null; byEn: string | null; at: string | null };
export type Change = {
  id: string;
  at: string; // when it was made
  kind: Kind;
  about: string; // the parcel or farm, for the list
  method: "POST" | "PUT" | "PATCH";
  path: string;
  body: Record<string, unknown>;
  photos?: { number: string; name: string }[]; // in the safe store, sent before the change itself
  sent?: number; // how many of its photos have arrived
  state: "waiting" | "refused" | "choose" | "kept"; // kept: sent, but not in a backup of the server yet
  why?: string; // the backend's word
  theirs?: Theirs;
  keptSince?: string;
};
export type NewChange = Omit<Change, "id" | "at" | "state" | "sent">;

const NAME = "outbox";
let list: Change[] = [];
let client: QueryClient | null = null;
const listeners = new Set<() => void>();

function set(next: Change[]) {
  list = next;
  listeners.forEach((l) => l());
  if (OFFLINE) void safe.put(NAME, list);
}
const update = (id: string, what: Partial<Change>) => set(list.map((c) => (c.id === id ? { ...c, ...what } : c)));

async function drop(change: Change) {
  set(list.filter((c) => c.id !== change.id));
  for (const p of change.photos ?? []) await photoStore.remove(p.name);
}

export const outbox = {
  list: () => list,
  unsent: () => list.filter((c) => c.state !== "kept"),
  /** At the start: what waits from the last time, shown on top of the saved copy. */
  async open(queryClient: QueryClient) {
    client = queryClient;
    list = (await safe.get<Change[]>(NAME)) ?? [];
    listeners.forEach((l) => l());
    showAll();
  },
  /** At logout. */
  close() {
    list = [];
    listeners.forEach((l) => l());
  },
  throwAway: async (change: Change) => {
    await drop(change);
    await client?.invalidateQueries();
  },
  /** After "somebody else changed this too": mine is sent again, knowing theirs. */
  async useMine(change: Change) {
    const seen = { ...(change.body.seen as object), [change.kind === "crop" ? "crop" : "name"]: change.theirs?.value };
    update(change.id, { state: "waiting", theirs: undefined, why: undefined, body: { ...change.body, seen } });
    await flush();
  },
  /** The nightly backup of the server has it now: the phone needs it no longer. */
  async backupMade(at: string | null) {
    if (!at) return;
    for (const c of list.filter((x) => x.state === "kept" && x.keptSince! < at)) await drop(c);
  },
};

/** Shows the waiting changes on top of what the backend said, as if they were done. */
export function showAll() {
  if (client) for (const c of list) if (c.state === "waiting") patches[c.kind]?.(client, c);
}

/**
 * Makes a change: sends it at once, or keeps it until there is internet. "sent" or "queued"; a change that the
 * backend refuses at once throws, like any other request.
 */
export async function make(change: NewChange): Promise<{ how: "sent" | "queued"; answer?: unknown }> {
  const mine: Change = { ...change, id: newNumber(), at: new Date().toISOString(), state: "waiting" };
  if (!OFFLINE) {
    for (const p of mine.photos ?? []) await sendPhoto(mine, p);
    return { how: "sent", answer: await api.change(mine.method, mine.path, mine.body, mine.id) };
  }
  set([...list, mine]);
  if (client) patches[mine.kind]?.(client, mine);
  const { answers, errors } = await flush();
  if (answers.has(mine.id)) return { how: "sent", answer: answers.get(mine.id) };
  const error = errors.get(mine.id);
  if (error) {
    // Refused while the person is looking: the page says why, as always. Nothing stays behind.
    const now = list.find((c) => c.id === mine.id);
    if (now?.state !== "choose") {
      await drop(mine);
      await client?.invalidateQueries();
    }
    throw error;
  }
  return { how: "queued" };
}

async function sendPhoto(change: Change, photo: { number: string; name: string }) {
  const base64 = await photoStore.get(photo.name);
  if (!base64) throw new ApiError(400, "bad_photo");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  await api.upload(`${change.path.replace(/\/report$/, "")}/photos/${photo.number}`, bytes);
}

type Result = { answers: Map<string, unknown>; errors: Map<string, ApiError> };
let running: Promise<Result> | null = null;
/** Sends what waits, one after the other. Stops at the first one that doesn't arrive. */
export function flush(): Promise<Result> {
  // One round at a time. A change that was added during a round gets the next one.
  running = (running ?? Promise.resolve(null)).catch(() => null).then(round);
  return running;
}
async function round(): Promise<Result> {
  const result: Result = { answers: new Map(), errors: new Map() };
  for (;;) {
    const change = list.find((c) => c.state === "waiting" && !result.answers.has(c.id));
    if (!change) break;
    try {
      const photos = change.photos ?? [];
      for (let i = change.sent ?? 0; i < photos.length; i++) {
        await sendPhoto(change, photos[i]);
        update(change.id, { sent: i + 1 });
      }
      result.answers.set(change.id, await api.change(change.method, change.path, change.body, change.id));
      if (change.kind === "report" && OFFLINE) update(change.id, { state: "kept", keptSince: new Date().toISOString() });
      else await drop(change);
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError(500, "server_error");
      // Not arrived, or not now: it waits, and so does everything behind it.
      if (error.status === 0 || error.status === 401 || error.status === 426 || error.status === 429 || error.status >= 500) break;
      result.errors.set(change.id, error);
      update(change.id, error.message === "changed" ? { state: "choose", why: "changed", theirs: error.now } : { state: "refused", why: error.message });
    }
  }
  if (result.answers.size > 0) {
    await client?.invalidateQueries();
    showAll();
  }
  return result;
}

const watch = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
/** All changes that aren't safe on the server yet. */
export const useOutbox = () => useSyncExternalStore(watch, outbox.list, outbox.list);
