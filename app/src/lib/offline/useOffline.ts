// Everything that runs by itself for work without internet: sending what waits, loading ahead what the person
// will need, and locking a phone that had no contact for a month.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { adminRepo } from "@/features/admin/adminRepo";
import { useAuth, type Role } from "@/features/auth/authStore";
import { fieldsRepo } from "@/features/fields/fieldsRepo";
import { useFields } from "@/features/fields/hooks";
import { farmPictureQuery } from "@/features/fields/useFarmPicture";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { suggestionsRepo } from "@/features/moderator/suggestionsRepo";
import { api } from "@/lib/api";
import { OFFLINE } from "./mode";
import { lastContact, onConnected, useOnline } from "./online";
import { flush, outbox, useOutbox } from "./outbox";
import { keepCopy } from "./savedCopy";

const AGAIN_MS = 60_000;
const MOST_AHEAD = 80; // parcels
const LOCK_MS = 30 * 86_400_000;

export function useOffline() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const person = profile?.id;
  const waiting = useOutbox().some((c) => c.state === "waiting");

  useEffect(() => (OFFLINE ? keepCopy(queryClient) : undefined), [queryClient]);

  // The connection is back, the app is opened again, or a minute has passed.
  useEffect(() => {
    if (!OFFLINE || !person) return;
    const again = () => {
      if (outbox.list().some((c) => c.state === "waiting")) void flush();
      else void queryClient.refetchQueries({ queryKey: ["profile"] });
    };
    const stop = onConnected(again);
    const app = AppState.addEventListener("change", (s) => s === "active" && again());
    return () => {
      stop();
      app.remove();
    };
  }, [person, queryClient]);
  useEffect(() => {
    if (!OFFLINE || !waiting) return;
    const timer = setInterval(() => void flush(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [waiting]);

  // Sent reports leave the phone after the server's next backup.
  const backup = useQuery({ queryKey: ["backupTime"], enabled: OFFLINE && !!person, refetchInterval: 30 * 60_000, queryFn: async () => (await api.get<{ backup: string | null }>("/me")).backup }).data;
  useEffect(() => void outbox.backupMade(backup ?? null), [backup]);

  useLoadAhead();
}

/** What the pages of a role ask for, by the same names as on those pages. */
const listsOf = (role: Role): [string[], () => Promise<unknown>][] => [
  [["crops"], inspectionsRepo.crops],
  ...(role === "farm_owner" ? [] : ([[["inspections", "all"], () => inspectionsRepo.list()]] as [string[], () => Promise<unknown>][])),
  ...(role === "moderator" || role === "admin" ? ([[["suggestions"], suggestionsRepo.list]] as [string[], () => Promise<unknown>][]) : []),
  ...(role === "admin"
    ? ([
        [["requests", "all"], () => inspectionsRepo.requests()],
        [["admin", "farms"], adminRepo.farms],
        [["admin", "parcels"], adminRepo.parcels],
        [["admin", "people"], adminRepo.people],
      ] as [string[], () => Promise<unknown>][])
    : []),
];

/** The squares and the weeks of every parcel, so that all of them open without internet. */
function useLoadAhead() {
  const queryClient = useQueryClient();
  const role = useAuth().profile?.role;
  const fields = useFields(OFFLINE && !!role).data; // not before the login
  const online = useOnline();
  useEffect(() => {
    if (!OFFLINE || !fields || !online || !role) return;
    let on = true;
    void (async () => {
      for (const [queryKey, queryFn] of listsOf(role)) if (on) await queryClient.prefetchQuery({ queryKey, queryFn, staleTime: 5 * 60_000 });
      for (const farm of new Set(fields.map((f) => f.farmId))) if (on) await queryClient.prefetchQuery(farmPictureQuery(farm));
      if (role === "inspector" || role === "admin") return; // no crop health for them
      for (const f of fields.slice(0, MOST_AHEAD)) {
        if (!on) return;
        const fresh = { staleTime: 6 * 3_600_000 };
        await queryClient.prefetchQuery({ queryKey: ["fields", f.id, "squares", "latest"], queryFn: () => fieldsRepo.squares(f.id), ...fresh });
        if (role !== "farm_owner") await queryClient.prefetchQuery({ queryKey: ["fields", f.id, "history"], queryFn: () => fieldsRepo.history(f.id), ...fresh });
      }
    })();
    return () => {
      on = false;
    };
  }, [fields, online, role, queryClient]);
}

/** True when the phone had no contact for 30 days: it locks itself until it connects. */
export function useLocked(): boolean {
  const online = useOnline();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!OFFLINE) return;
    const sub = AppState.addEventListener("change", () => setNow(Date.now()));
    return () => sub.remove();
  }, []);
  const contact = lastContact();
  return OFFLINE && !online && contact !== null && now - contact > LOCK_MS;
}
