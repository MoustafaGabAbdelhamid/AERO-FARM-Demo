// Turns a field's status and main problem into plain words: what's wrong and what to do.
// The sentences live in the translation files ("problem", "todo", "tip"). They are DEMO advice
// until an agronomist checks them.
import type { TFunction } from "i18next";
import { Linking, Platform } from "react-native";

import type { IconName } from "@/components/Icon";
import { needsAttention, stateOf, type Status } from "@/constants/labels";
import { isStale } from "@/lib/dates";
import type { LatLng } from "@/lib/geo";
import { shown } from "@/lib/names";
import type { Cause, Field } from "./types";

// One picture per problem, so a farm owner who reads little still recognises it.
export const CAUSE_ICON: Record<Cause, IconName> = {
  vegetation: "vegetation",
  chlorophyll: "chlorophyll",
  water: "water",
  salinity: "salinity",
};

/** The main problem today, if the field has one worth acting on. */
export function problemOf(field: Field): Cause | undefined {
  return needsAttention(field.status.today) ? field.problems.today : undefined;
}

/** Translation key for the one sentence that says what to do, for a field or one square. */
export const todoKey = (status: Status, cause: Cause | undefined): string =>
  cause && needsAttention(status) ? `todo.${cause}.${status}` : `tip.${stateOf(status)}`;

/**
 * The sentence to show. With an old picture we never give a firm order: the farm owner looks first.
 * (The "look first" warning itself is shown separately, above the sentence.)
 */
export function todoSentence(t: TFunction, field: Field): string {
  const todo = t(todoKey(field.status.today, problemOf(field)));
  return isStale(field.updatedAt) && problemOf(field) ? t("common.ifYouSee", { todo }) : todo;
}

/** Opens the phone's maps app at a point, so the farm owner can walk to that exact spot. */
export function openInMaps(p: LatLng, label: string) {
  const ll = `${p.latitude},${p.longitude}`;
  const name = encodeURIComponent(shown(label));
  const url = Platform.select({
    ios: `http://maps.apple.com/?ll=${ll}&q=${name}`,
    android: `geo:${ll}?q=${ll}(${name})`,
    default: `https://www.google.com/maps/search/?api=1&query=${ll}`,
  });
  return Linking.openURL(url);
}
