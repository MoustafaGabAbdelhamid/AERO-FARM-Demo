// Colours and words for a report request's state, borrowed from the condition colours so the
// app keeps one set: blue needs a report, amber waiting for review, green approved, red redo.
import { IN_REVIEW, NEEDS_REPORT, STATUS } from "@/constants/labels";
import type { RequestStatus } from "./inspectionsRepo";

export const REQUEST_STYLE: Record<RequestStatus, (typeof STATUS)[keyof typeof STATUS]> = {
  waiting: NEEDS_REPORT,
  pending: IN_REVIEW,
  approved: STATUS.healthy,
  rejected: STATUS.critical,
};

/** The request that decides a parcel's colour: the open one, or else the latest approved. */
export function requestForParcel<T extends { parcelId: string; status: RequestStatus; requestedAt: string }>(
  requests: T[],
  parcelId: string,
): T | undefined {
  const mine = requests.filter((r) => r.parcelId === parcelId).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  return mine.find((r) => r.status !== "approved") ?? mine[0];
}
