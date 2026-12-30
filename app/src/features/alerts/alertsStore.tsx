// The farm owner's alerts: at most one open alert for a parcel. It follows the newest clear picture, and
// closes by itself when the parcel is healthy again.
// "I did it" saves the time, so it is kept on every phone and the moderator can see it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { needsAttention, type Status } from "@/constants/labels";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { toCause } from "@/features/fields/fieldsRepo";
import type { Cause, Field } from "@/features/fields/types";
import { tell } from "@/components/Popup";
import { api, type ApiError } from "@/lib/api";
import { make } from "@/lib/offline/outbox";
import i18n from "@/lib/i18n";

export type Alert = {
  id: string;
  date: string; // the picture the alert is about
  field: Field;
  status: Status;
  cause?: Cause; // the main reason when the alert was made
};

type Row = { waits?: boolean; id: string; parcel: string; cause: string | null; picture: string; madeAt: string; doneAt: string | null; betterAt: string | null };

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

/** Open alerts (newest first), closed ones with their day, and ways to mark done or undo. */
export function useAlerts() {
  const { data: rows, isPending, isError, refetch } = useAlertRows();
  const { data: fields } = useFields();
  const queryClient = useQueryClient();

  const setRead = useMutation({
    mutationFn: ({ id, read }: { id: string; read: boolean }) => {
      const parcel = fields?.find((f) => f.id === rows?.find((r) => r.id === id)?.parcel);
      return make({ kind: "alert", about: parcel?.name ?? "", method: "PUT", path: `/alerts/${id}`, body: { done: read, at: new Date().toISOString() } });
    },
    onMutate: async ({ id, read }) => {
      // Move it at once; the database follows.
      queryClient.setQueriesData<Row[]>({ queryKey: ["alerts"] }, (old) =>
        old?.map((r) => (r.id === id ? { ...r, doneAt: read ? new Date().toISOString() : null } : r)),
      );
    },
    // Too old to send: the update page says that by itself.
    onError: (e) => (e as ApiError).status !== 426 && tell({ tone: "danger", icon: "critical", title: i18n.t("alerts.notSaved") }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["alerts"] }),
  });

  return useMemo(() => {
    const fieldById = new Map((fields ?? []).map((f) => [f.id, f]));
    const all: (Alert & { doneAt: string | null; betterAt: string | null; waits: boolean })[] = [];
    for (const r of rows ?? []) {
      const field = fieldById.get(r.parcel);
      if (!field) continue;
      all.push({
        id: r.id,
        date: r.picture,
        field,
        status: needsAttention(field.status.today) ? field.status.today : "stressed",
        cause: toCause(r.cause),
        doneAt: r.doneAt,
        betterAt: r.betterAt,
        waits: !!r.waits,
      });
    }
    return {
      isPending,
      isError,
      refetch,
      fresh: all.filter((a) => !a.doneAt && !a.betterAt),
      done: all.filter((a) => a.doneAt || a.betterAt).map((a) => ({ alert: a as Alert, doneOn: (a.doneAt ?? a.betterAt)!.slice(0, 10), better: !a.doneAt, waits: a.waits })),
      markDone: (id: string) => setRead.mutate({ id, read: true }),
      undoDone: (id: string) => setRead.mutate({ id, read: false }),
    };
  }, [rows, fields, setRead, isPending, isError, refetch]);
}
