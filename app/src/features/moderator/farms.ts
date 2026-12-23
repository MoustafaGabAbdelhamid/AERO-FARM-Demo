// Helpers for the farm views: group parcels into farms and add up areas by status and by crop.
import { stateOf, type HealthState, type Status } from "@/constants/labels";
import type { Crop, Field, Period } from "@/features/fields/types";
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

// Worst first, so the bar and its legend start with what needs attention.
const STATE_ORDER: { state: HealthState; color: Status }[] = [
  { state: "notHealthy", color: "stressed" },
  { state: "healthy", color: "healthy" },
  { state: "transition", color: "transition" },
  { state: "noData", color: "noData" },
];

/** Area in each state for the chosen week, worst first, empty ones left out. */
export function areaByState(parcels: Field[], period: Period) {
  return STATE_ORDER.map(({ state, color }) => ({
    state,
    color,
    areaHa: parcels.filter((f) => stateOf(f.status[period]) === state).reduce((s, f) => s + f.areaHa, 0),
  })).filter((x) => x.areaHa > 0);
}

/** Area of each crop, biggest first. */
export function cropMix(parcels: Field[]) {
  const by = new Map<Crop, number>();
  for (const f of parcels) by.set(f.crop, (by.get(f.crop) ?? 0) + f.areaHa);
  return [...by.entries()].map(([crop, areaHa]) => ({ crop, areaHa })).sort((a, b) => b.areaHa - a.areaHa);
}
