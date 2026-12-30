// Colours and words for a report request's state, borrowed from the condition colours so the
// app keeps one set: blue needs a report, amber waiting for review, green approved, red redo.
import { IN_REVIEW, NEEDS_REPORT, STATUS } from "@/constants/labels";
import type { RequestStatus } from "./inspectionsRepo";

export const REQUEST_STYLE: Record<RequestStatus, (typeof STATUS)[keyof typeof STATUS]> = {
  waiting: NEEDS_REPORT,
  pending: IN_REVIEW,
  approved: STATUS.healthy,
  rejected: STATUS.critical,
  cancelled: STATUS.noData,
};

/** Something the inspector still has to do. */
export const isToDo = (r: { status: RequestStatus }) => r.status === "waiting" || r.status === "rejected";

/** Still in work: it can't be asked a second time. */
export const isOpen = (r: { status: RequestStatus }) => r.status !== "approved" && r.status !== "cancelled";

type Numbered = { id: string; parcelId: string; squareKey: string | null; requestedAt: string };

/** A parcel's squares in a fixed order, to call them "square 1", "square 2", ... */
export function squareNumbers<T extends Numbered>(requests: T[]): Map<string, number> {
  const out = new Map<string, number>();
  const next = new Map<string, number>();
  for (const r of [...requests].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id.localeCompare(b.id))) {
    if (!r.squareKey) continue;
    const n = (next.get(r.parcelId) ?? 0) + 1;
    next.set(r.parcelId, n);
    out.set(r.id, n);
  }
  return out;
}

// What he must do first comes first: redo, then new, then what waits for the admin.
const TODO_ORDER: Record<RequestStatus, number> = { rejected: 0, waiting: 1, pending: 2, approved: 3, cancelled: 4 };

type Ordered = { status: RequestStatus; requestedAt: string };
export const byWhatIsFirst = (a: Ordered, b: Ordered) => TODO_ORDER[a.status] - TODO_ORDER[b.status] || b.requestedAt.localeCompare(a.requestedAt);

/** The request that a tap on a parcel opens: the one to do first, or else the latest. */
export function requestForParcel<T extends { parcelId: string; status: RequestStatus; requestedAt: string }>(
  requests: T[],
  parcelId: string,
): T | undefined {
  return requests
    .filter((r) => r.parcelId === parcelId)
    .sort(byWhatIsFirst)[0];
}
