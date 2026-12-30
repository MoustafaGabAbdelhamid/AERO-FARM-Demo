// The farm owner's alerts. They are made automatically when
// a new satellite week arrives: "not healthy" now, or "may not be healthy next week".
// "I did it" saves the time, so it is kept on every phone and the moderator can see it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { needsAttention, type Status } from "@/constants/labels";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { toCause } from "@/features/fields/fieldsRepo";
import type { Cause, Field } from "@/features/fields/types";
import { api } from "@/lib/api";

export type AlertKind = "now_not_healthy" | "forecast_not_healthy";

export type Alert = {
  id: string;
  kind: AlertKind;
  date: string; // satellite picture date of the week the alert is about
  field: Field;
  status: Status;
  cause?: Cause; // the main reason when the alert was made
};

type Row = { id: string; parcel: string; kind: AlertKind; cause: string | null; madeAt: string; doneAt: string | null; picture: string | null };

export function useAlertRows() {
  const { profile } = useAuth();
  const isOwner = profile?.role === "farm_owner";
  return useQuery({
    queryKey: ["alerts", profile?.id],
    enabled: isOwner,
    refetchInterval: 5 * 60_000,
    queryFn: async () => (await api.get<{ alerts: Row[] }>("/alerts")).alerts,
  });
}

/** New alerts (newest first), done alerts with their done day, and ways to mark done or undo. */
export function useAlerts() {
  const { data: rows } = useAlertRows();
  const { data: fields } = useFields();
  const queryClient = useQueryClient();

  const setRead = useMutation({
    mutationFn: ({ id, read }: { id: string; read: boolean }) => api.put(`/alerts/${id}`, { done: read }),
    onMutate: async ({ id, read }) => {
      // Move it at once; the database follows.
      queryClient.setQueriesData<Row[]>({ queryKey: ["alerts"] }, (old) =>
        old?.map((r) => (r.id === id ? { ...r, doneAt: read ? new Date().toISOString() : null } : r)),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["alerts"] }),
  });

  return useMemo(() => {
    const fieldById = new Map((fields ?? []).map((f) => [f.id, f]));
    const all: (Alert & { readAt: string | null })[] = [];
    for (const r of rows ?? []) {
      const field = fieldById.get(r.parcel);
      if (!field) continue;
      all.push({
        id: r.id,
        kind: r.kind,
        date: r.picture ?? r.madeAt.slice(0, 10),
        field,
        // The colour follows the parcel's score today; a forecast has no score.
        status: r.kind === "now_not_healthy" && needsAttention(field.status.today) ? field.status.today : "stressed",
        cause: toCause(r.cause),
        readAt: r.doneAt,
      });
    }
    return {
      fresh: all.filter((a) => !a.readAt),
      done: all.filter((a) => a.readAt).map((a) => ({ alert: a as Alert, doneOn: a.readAt!.slice(0, 10) })),
      markDone: (id: string) => setRead.mutate({ id, read: true }),
      undoDone: (id: string) => setRead.mutate({ id, read: false }),
    };
  }, [rows, fields, setRead]);
}
