// The first thing an owner reads: how many parcels need them, or that all is well.
import type { TFunction } from "i18next";

import { needsAttention, stateOf } from "@/constants/labels";
import type { Field } from "./types";

export function ownerSentence(t: TFunction, parcels: Field[]): string {
  const all = parcels.length;
  if (all === 0) return t("top.welcome");
  const bad = parcels.filter((p) => needsAttention(p.status.today)).length;
  if (bad === 0) {
    if (!parcels.every((p) => stateOf(p.status.today) === "healthy")) return t("top.owner.nothing");
    return all === 1 ? t("top.owner.fineOne") : t("top.owner.fine");
  }
  if (bad === all) return all === 1 ? t("top.owner.only") : t("top.owner.all");
  if (all === 2) return t("top.owner.oneOfTwo");
  return t("top.owner.needs", { count: bad, all });
}
