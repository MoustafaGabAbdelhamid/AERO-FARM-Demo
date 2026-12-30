// Helpers for the farm views: group parcels into farms and add up areas by colour.
import { needsAttention, type Status } from "@/constants/labels";
import type { Field, Period } from "@/features/fields/types";
import { HA_PER_FEDDAN } from "@/lib/geo";

export type Farm = { id: string; name: string; parcels: Field[]; areaHa: number };

/** Parcels grouped into farms, farms in name order, parcels in name order. */
export function groupFarms(fields: Field[]): Farm[] {
  const byFarm = new Map<string, Field[]>();
  for (const f of fields) byFarm.set(f.farmId, [...(byFarm.get(f.farmId) ?? []), f]);
  return [...byFarm.values()]
    .map((list) => {
      const parcels = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      return { id: list[0].farmId, name: list[0].farmName, parcels, areaHa: list.reduce((s, f) => s + f.areaHa, 0) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const feddan = (ha: number) => Math.round((ha / HA_PER_FEDDAN) * 10) / 10;

// Worst first, so the bar starts with what needs attention.
const COLOURS: Status[] = ["critical", "stressed", "watch", "healthy", "transition", "noData"];

/** Area in each colour for the chosen week, worst first, empty ones left out. */
export function areaByColour(parcels: Field[], period: Period) {
  return COLOURS.map((color) => ({
    color,
    areaHa: parcels.filter((f) => f.status[period] === color).reduce((s, f) => s + f.areaHa, 0),
  })).filter((x) => x.areaHa > 0);
}

export const badParcels = (parcels: Field[], period: Period) => parcels.filter((f) => needsAttention(f.status[period]));

/** The day of the newest picture of a farm; undefined when there is none yet. */
export const newestPicture = (parcels: Field[]) =>
  parcels
    .map((f) => f.updatedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
