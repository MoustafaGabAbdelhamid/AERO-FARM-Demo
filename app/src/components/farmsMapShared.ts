// Every farm on one map: a marker for each, and its parcels after a press.
import type { MapParcel } from "@/features/moderator/components/farmMapShared";
import type { IconName } from "./Icon";

/** Parcels as borders only: where they are, without any crop results. */
export const bordersOnly = (parcels: { id: string; name: string; boundary: MapParcel["boundary"] }[]): MapParcel[] =>
  parcels.map((p) => ({ id: p.id, name: p.name, boundary: p.boundary, status: "noData", outlineOnly: true }));

export type FarmOnMap = {
  id: string;
  name: string;
  parcels: MapParcel[];
  count: number | null; // in the marker: a number that asks for care, 0 = all well, null = nothing is known
  says: string; // the marker's name for screen readers
  icon?: IconName; // instead of the check, when there is nothing to count
  calm?: boolean; // the number is only a number: nothing there asks for care
};

export type FarmsMapProps = { farms: FarmOnMap[]; onOpenParcel: (parcel: string) => void };
