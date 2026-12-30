import { useQuery, useQueryClient } from "@tanstack/react-query";

import { SEVERITY } from "@/constants/labels";
import { fieldsRepo } from "./fieldsRepo";
import type { Field } from "./types";

// Worst fields first, so problems are at the top of the list.
const bySeverity = (fields: Field[]) =>
  [...fields].sort(
    (a, b) => SEVERITY[b.status.today] - SEVERITY[a.status.today] || a.name.localeCompare(b.name),
  );

export function useFields(wanted = true) {
  return useQuery({ queryKey: ["fields"], enabled: wanted, queryFn: fieldsRepo.list, select: bySeverity });
}

/** One field. If the list already has it, it shows at once and is refreshed behind. */
export function useField(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["fields", id],
    queryFn: () => fieldsRepo.get(id),
    // From the list, with its age: it shows at once, is refreshed behind, and stays when there is no internet.
    initialData: () => queryClient.getQueryData<Field[]>(["fields"])?.find((f) => f.id === id),
    initialDataUpdatedAt: () => queryClient.getQueryState(["fields"])?.dataUpdatedAt,
  });
}

/** The field's 10 m squares for the newest week, or for one past week (runId). */
export function useFieldSquares(id: string, runId?: string, enabled = true) {
  return useQuery({ queryKey: ["fields", id, "squares", runId ?? "latest"], queryFn: () => fieldsRepo.squares(id, runId), enabled });
}

/** The parcel's condition week by week (moderator history). */
export function useFieldHistory(id: string) {
  return useQuery({ queryKey: ["fields", id, "history"], queryFn: () => fieldsRepo.history(id) });
}
