// Every farm on one map: a marker for each, and its parcels after a press.
import type { MapParcel } from "@/features/moderator/components/farmMapShared";

export type FarmOnMap = {
  id: string;
  name: string;
  parcels: MapParcel[];
  count: number | null; // in the marker: a number that asks for care, 0 = all well, null = nothing is known
  says: string; // the marker's name for screen readers
};

export type FarmsMapProps = { farms: FarmOnMap[]; onOpenParcel: (parcel: string) => void };
