// The places of each role, for the phone's menu and the computer's. The computer has room for more of the
// admin's places; on a phone those are a tap further.
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, usePathname } from "expo-router";
import { useTranslation } from "react-i18next";

import type { IconName } from "@/components/Icon";
import { useAlerts } from "@/features/alerts/alertsStore";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { useMyRequests } from "@/features/inspector/hooks";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { isToDo } from "@/features/inspector/requestStyle";
import { useSuggestions } from "@/features/moderator/suggestionsRepo";

export type Place = { title: string; icon: IconName; href: string; count?: number; also?: string[]; group?: string }; // also: pages under it. group: a heading over it

/** On a computer: the places, which of them the open page belongs to, and whether it is that place itself. */
export function useHere() {
  const places = usePlaces(true);
  const path = usePathname();
  const { part } = useLocalSearchParams<{ part?: string }>();
  const address = part ? `${path}?part=${part}` : path;
  const own = places.find((p) => p.href === address || (p.href === "/reports?part=check" && address === "/reports"));
  return { places, here: own ?? places.find((p) => p.also?.some((a) => path.startsWith(a))), isOwn: !!own || path === "/account" };
}

export function usePlaces(wide: boolean): Place[] {
  const { t } = useTranslation();
  const role = useAuth().profile?.role;
  const isAdmin = role === "admin";
  const newAlerts = useAlerts().fresh.length;
  const reports = useQuery({ queryKey: ["inspections", "waiting"], queryFn: () => inspectionsRepo.list({ waitingOnly: true }), enabled: isAdmin }).data?.length ?? 0;
  const suggested = (useSuggestions(isAdmin).data ?? []).filter((s) => s.state === "waiting").length;
  const toDo = (useMyRequests(role === "inspector").data ?? []).filter(isToDo).length;
  // Farm owners with one farm see "My farm"; with several, "My farms".
  const farms = new Set((useFields().data ?? []).map((f) => f.farmId)).size;
  switch (role) {
    case "farm_owner":
      return [
        { title: t(farms > 1 ? "tabs.myFarms" : "tabs.myFarm"), icon: "fields", href: "/", also: ["/field/"] },
        { title: t("tabs.alerts"), icon: "alerts", href: "/alerts", count: newAlerts },
      ];
    case "inspector":
      return [
        { title: t("tabs.inspect"), icon: "report", href: "/", count: toDo, also: ["/inspect/"] },
        { title: t("tabs.map"), icon: "fields", href: "/map" },
      ];
    case "moderator":
      return [
        // A computer has a dashboard, and the farms as their own place; a phone has the farms as its first page.
        ...(wide
          ? [
              { title: t("tabs.dashboard"), icon: "dashboard" as const, href: "/" },
              { title: t("tabs.farms"), icon: "fields" as const, href: "/farms", also: ["/farm", "/field/", "/history"] },
            ]
          : [{ title: t("tabs.farms"), icon: "fields" as const, href: "/", also: ["/farm", "/field/", "/history"] }]),
        { title: t("tabs.suggestions"), icon: "report", href: "/suggestions", also: ["/suggest"] },
      ];
    case "admin":
      return wide
        ? [
            { title: t("tabs.dashboard"), icon: "dashboard", href: "/" },
            { group: t("menu.visits"), title: t("admin.dashboard.toCheck"), icon: "report", href: "/reports?part=check", count: reports, also: ["/admin/report/"] },
            { title: t("admin.reports.suggestions"), icon: "note", href: "/reports?part=suggestions", count: suggested, also: ["/admin/accept/"] },
            { title: t("admin.reports.requests"), icon: "camera", href: "/reports?part=requests", also: ["/admin/request/"] },
            { group: t("menu.farmsAndPeople"), title: t("tabs.farms"), icon: "fields", href: "/farms", also: ["/admin/farm", "/admin/parcel", "/admin/import"] },
            { title: t("tabs.people"), icon: "people", href: "/people", also: ["/admin/person", "/admin/give"] },
            { title: t("admin.sensors.title"), icon: "sensor", href: "/admin/sensors" },
            { title: t("activity.short"), icon: "history", href: "/admin/activity" },
          ]
        : [
            { title: t("tabs.dashboard"), icon: "dashboard", href: "/" },
            { title: t("tabs.reports"), icon: "report", href: "/reports", count: reports + suggested },
            { title: t("tabs.farms"), icon: "fields", href: "/farms" },
            { title: t("tabs.people"), icon: "people", href: "/people" },
          ];
    default:
      return [];
  }
}
