// Who did what, in words. The backend keeps this list; nobody can change it.
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { IconName } from "@/components/Icon";
import { NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import type { Tone } from "@/components/List";
import { useCrops } from "@/features/inspector/hooks";
import { api } from "@/lib/api";
import { both } from "@/lib/names";

const LOOK = {
  person_added: ["addPerson", "info"],
  person_on: ["account", "success"],
  person_off: ["off", "danger"],
  person_changed: ["account", "plain"],
  password_made: ["key", "warning"],
  password_chosen: ["key", "plain"],
  access_given: ["add", "info"],
  access_taken: ["minus", "warning"],
  farm_added: ["addFarm", "info"],
  farm_renamed: ["fields", "plain"],
  farm_archived: ["archive", "warning"],
  farm_restored: ["fields", "success"],
  parcel_added: ["addFarm", "info"],
  parcel_renamed: ["fields", "plain"],
  border_changed: ["fields", "warning"],
  crop_changed: ["different", "info"],
  crop_undone: ["redo", "plain"],
  reports_asked: ["camera", "info"],
  request_cancelled: ["close", "plain"],
  requests_moved: ["different", "plain"],
  report_approved: ["healthy", "success"],
  report_rejected: ["redo", "danger"],
  suggestion_accepted: ["healthy", "success"],
  suggestion_declined: ["close", "plain"],
  sensor_added: ["sensor", "info"],
  sensor_key: ["key", "warning"],
  sensor_on: ["sensor", "success"],
  sensor_off: ["sensor", "danger"],
  sensor_renamed: ["sensor", "plain"],
} as const satisfies Record<string, readonly [IconName, Tone]>;
export type What = keyof typeof LOOK;

type Row = {
  id: string | number;
  at: string;
  what: What;
  details: { from?: number | null; to?: number | null; count?: number; name?: string };
  who: string | null;
  whoEn: string | null;
  farm: string | null;
  farmEn: string | null;
  parcel: string | null;
  parcelEn: string | null;
  person: string | null;
  personEn: string | null;
};
export type Change = { id: string; at: string; what: What; icon: IconName; tone: Tone; details: Row["details"]; who: string | null; about: string[] };

export const useActivity = (filter: { farm?: string | null; person?: string | null } = {}) =>
  useQuery({
    queryKey: ["admin", "activity", filter.farm ?? null, filter.person ?? null],
    queryFn: async (): Promise<Change[]> => {
      const ask = Object.entries(filter).flatMap(([k, v]) => (v ? [`${k}=${v}`] : []));
      const { activity } = await api.get<{ activity: Row[] }>(`/admin/activity${ask.length ? `?${ask.join("&")}` : ""}`);
      return activity
        .filter((a) => a.what in LOOK)
        .map((a) => ({
          id: String(a.id),
          at: a.at,
          what: a.what,
          icon: LOOK[a.what][0],
          tone: LOOK[a.what][1],
          details: a.details,
          who: a.who && both(a.who, a.whoEn),
          about: [a.details.name, a.parcel && both(a.parcel, a.parcelEn), !a.parcel && a.farm && both(a.farm, a.farmEn), a.person && a.person !== a.who && both(a.person, a.personEn)].filter((x): x is string => !!x),
        }));
    },
  });

/** "Crop: wheat → onion", "2 reports asked", "Farm archived". */
export function useChangeText() {
  const { t } = useTranslation();
  const crops = useCrops().data ?? [];
  const nameOf = useCropName();
  return (c: Change) => {
    if ((c.what === "crop_changed" || c.what === "crop_undone") && "to" in c.details)
      return t("admin.crop.changed", { from: nameOf(crops, c.details.from ?? NOTHING_PLANTED), to: nameOf(crops, c.details.to ?? NOTHING_PLANTED) });
    return t(`activity.what.${c.what}`);
  };
}
