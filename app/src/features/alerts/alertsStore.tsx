// The farm owner's alerts, from the database (table alerts). They are made automatically when
// a new satellite week arrives: "not healthy" now, or "may not be healthy next week".
// "I did it" saves the time in read_at, so it is kept on every phone and the moderator can see it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { needsAttention, type Status } from "@/constants/labels";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { toCause } from "@/features/fields/fieldsRepo";
import type { Cause, Field } from "@/features/fields/types";
import { supabase } from "@/lib/supabase";

export type AlertKind = "now_not_healthy" | "forecast_not_healthy";

export type Alert = {
  id: string;
  kind: AlertKind;
  date: string; // satellite picture date of the week the alert is about
  field: Field;
  status: Status;
  cause?: Cause; // the main reason when the alert was made
};

type Row = {
  id: string;
  parcel_id: string;
  kind: AlertKind;
  main_cause: string | null;
  created_at: string;
  read_at: string | null;
  weekly_runs: { picture_date: string | null; week_start: string } | null;
};

export function useAlertRows() {
  const { profile } = useAuth();
  const isOwner = profile?.role === "farm_owner";
  return useQuery({
    queryKey: ["alerts", profile?.id],
    enabled: isOwner,
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alerts")
        .select("id, parcel_id, kind, main_cause, created_at, read_at, weekly_runs(picture_date, week_start)")
        .eq("owner_id", profile!.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
  });
}

/** New alerts (newest first), done alerts with their done day, and ways to mark done or undo. */
export function useAlerts() {
  const { data: rows } = useAlertRows();
  const { data: fields } = useFields();
  const queryClient = useQueryClient();

  const setRead = useMutation({
    mutationFn: async ({ id, read }: { id: string; read: boolean }) => {
      const { error } = await supabase
        .from("alerts")
        .update({ read_at: read ? new Date().toISOString() : null })
        .eq("id", id);
      if (error) throw error;
    },
    onMutate: async ({ id, read }) => {
      // Move it at once; the database follows.
      queryClient.setQueriesData<Row[]>({ queryKey: ["alerts"] }, (old) =>
        old?.map((r) => (r.id === id ? { ...r, read_at: read ? new Date().toISOString() : null } : r)),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["alerts"] }),
  });

  return useMemo(() => {
    const fieldById = new Map((fields ?? []).map((f) => [f.id, f]));
    const all: (Alert & { readAt: string | null })[] = [];
    for (const r of rows ?? []) {
      const field = fieldById.get(r.parcel_id);
      if (!field) continue;
      all.push({
        id: r.id,
        kind: r.kind,
        date: r.weekly_runs?.picture_date ?? r.weekly_runs?.week_start ?? r.created_at.slice(0, 10),
        field,
        // The colour follows the parcel's score today; a forecast has no score.
        status: r.kind === "now_not_healthy" && needsAttention(field.status.today) ? field.status.today : "stressed",
        cause: toCause(r.main_cause),
        readAt: r.read_at,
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
