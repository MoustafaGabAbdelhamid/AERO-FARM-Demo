// The inspectors' reports, for the list and for the page of one report.
import { useQuery } from "@tanstack/react-query";

import type { Field } from "@/features/fields/types";
import { inspectionsRepo, type CropChoice, type Inspection } from "@/features/inspector/inspectionsRepo";

export const useReports = () => useQuery({ queryKey: ["inspections", "all"], queryFn: () => inspectionsRepo.list() });

const DAY = 86_400_000;
/** What the admin should know about how a report arrived. */
export const marksOf = (r: Inspection): ("old" | "afterCancelling" | "afterSwitchingOff" | "notReal")[] => [
  ...(Date.parse(r.receivedAt) - Date.parse(r.photoDate) > 3 * DAY ? (["old"] as const) : []),
  ...(r.afterCancelling ? (["afterCancelling"] as const) : []),
  ...(r.afterSwitchingOff ? (["afterSwitchingOff"] as const) : []),
  ...(r.positionNotReal ? (["notReal"] as const) : []),
];

/** Sent, and nobody checked it yet. */
export const waitsForAdmin = (r: Inspection) => !r.review && !!r.requestId;

/** The inspector saw another crop than the recorded one. A second crop that is the recorded one counts as the same. */
export function otherCrop(report: Inspection, field: Field | null | undefined, crops: CropChoice[]): boolean {
  if (!field || crops.length === 0) return false;
  const seen = (id: number | null) => (id === null ? "none" : crops.find((c) => c.id === id)?.crop);
  return seen(report.cropId) !== field.crop && (report.secondCropId === null || seen(report.secondCropId) !== field.crop);
}
