// What needs the admin's care. The numbers of the dashboard are worked out here, from what the app already gets.
import type { TFunction } from "i18next";

import type { Role } from "@/features/auth/authStore";
import type { ParcelRow, Person } from "./adminRepo";

export type Access = { person: string; farm: string; parcel: string | null };

/** The parcels that no switched-on person of this role follows, by themselves or by the whole farm. */
export function unfollowed(parcels: ParcelRow[], access: Access[], people: Person[], role: Role): ParcelRow[] {
  const theirs = new Set(people.filter((p) => p.isActive && p.role === role).map((p) => p.id));
  const whole = new Set<string>();
  const single = new Set<string>();
  for (const a of access) {
    if (!theirs.has(a.person)) continue;
    if (a.parcel) single.add(a.parcel);
    else whole.add(a.farm);
  }
  return parcels.filter((p) => !whole.has(p.farmId) && !single.has(p.id));
}

/** "7 farm owners, 3 inspectors, 2 moderators" */
export const rolesLine = (t: TFunction, managed: Person[]) =>
  (["farm_owner", "inspector", "moderator"] as const).map((role) => t(`admin.dashboard.${role}`, { count: managed.filter((p) => p.role === role).length })).join(t("common.comma"));
