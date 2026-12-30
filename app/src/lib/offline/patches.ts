// How a change looks on the phone before the backend has it: the saved answers are changed the same way.
import type { QueryClient } from "@tanstack/react-query";

import type { Change, Kind } from "./outbox";

type Row = Record<string, unknown> & { id: string };
const inLists = (qc: QueryClient, root: string[], id: unknown, what: (row: Row) => Row) =>
  qc.setQueriesData<unknown>({ queryKey: root }, (old: unknown) => (Array.isArray(old) ? old.map((r: Row) => (r?.id === id ? what(r) : r)) : (old as Row | undefined)?.id === id ? what(old as Row) : old));
const idIn = (c: Change) => c.path.split("/").find((p) => p.length === 36);

export const patches: Partial<Record<Kind, (qc: QueryClient, c: Change) => void>> = {
  alert: (qc, c) => inLists(qc, ["alerts"], idIn(c), (r) => ({ ...r, doneAt: c.body.done ? c.at : null, waits: true })),
  report: (qc, c) => inLists(qc, ["requests"], idIn(c), (r) => ({ ...r, status: "pending", waits: true })),
  review: (qc, c) => inLists(qc, ["inspections"], idIn(c), (r) => ({ ...r, review: c.body.approve ? "approved" : "rejected", reviewNote: c.body.reason ?? null, waits: true })),
  cancel: (qc, c) => inLists(qc, ["requests"], idIn(c), (r) => ({ ...r, status: "cancelled", waits: true })),
  photos: (qc, c) => inLists(qc, ["requests"], idIn(c), (r) => ({ ...r, photosNeeded: c.body.photos, waits: true })),
  suggestion: (qc, c) => inLists(qc, ["suggestions"], idIn(c), (r) => ({ ...r, state: c.body.accept ? "accepted" : "declined", answer: c.body.answer ?? null, waits: true })),
  parcel: (qc, c) => {
    if (c.body.name) for (const root of [["admin", "parcels"], ["fields"]]) inLists(qc, root, idIn(c), (r) => ({ ...r, name: c.body.name, ...(root[0] === "admin" ? { nameAr: c.body.name } : null) }));
  },
  crop: (qc, c) => inLists(qc, ["admin", "parcels"], idIn(c), (r) => ({ ...r, cropId: c.body.crop })),
  farm: (qc, c) => inLists(qc, ["admin", "farms"], idIn(c), (r) => ({ ...r, name: c.body.name, nameAr: c.body.name })),
};
