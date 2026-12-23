import { useQuery } from "@tanstack/react-query";

import { SEVERITY } from "@/constants/labels";
import { fieldsRepo } from "./fieldsRepo";
import type { Field } from "./types";

// Worst fields first, so problems are at the top of the list.
const bySeverity = (fields: Field[]) =>
  [...fields].sort(
    (a, b) => SEVERITY[b.status.today] - SEVERITY[a.status.today] || a.name.localeCompare(b.name),
  );

export function useFields() {
  return useQuery({ queryKey: ["fields"], queryFn: fieldsRepo.list, select: bySeverity });
}

export function useField(id: string) {
  return useQuery({ queryKey: ["fields", id], queryFn: () => fieldsRepo.get(id) });
}

/** The field's 10 m squares for the newest week, or for one past week (runId). */
export function useFieldSquares(id: string, runId?: string) {
  return useQuery({ queryKey: ["fields", id, "squares", runId ?? "latest"], queryFn: () => fieldsRepo.squares(id, runId) });
}

/** The parcel's condition week by week (moderator history). */
export function useFieldHistory(id: string) {
  return useQuery({ queryKey: ["fields", id, "history"], queryFn: () => fieldsRepo.history(id) });
}
