// Shared by the phone and web versions of the farm map.
import type { Status } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import type { MapMark } from "@/features/fields/types";
import type { LatLng } from "@/lib/geo";

export type MapParcel = {
  id: string;
  name: string;
  boundary: LatLng[];
  status: Status;
  // Inspector map: colour by report state instead of crop condition.
  paint?: { solid: string; border: string };
  outlineOnly?: boolean; // just the edge, no colour (no report asked)
  tappable?: boolean; // default true
  badge?: number; // a number on the parcel (how many squares are chosen in it)
};

export type FarmMapProps = {
  parcels: MapParcel[];
  onPressParcel?: (id: string) => void;
  showLabels?: boolean; // the name on each parcel
  // "outline": the farm as one shape, parcels not told apart (farm cards). "status": each parcel in its colour.
  marks?: MapMark[]; // squares on top of the parcels, e.g. the ones to visit
  showMe?: boolean; // the person's own position as a dot
  variant?: "status" | "outline";
  farmTag?: string; // the farm's name in its middle (farm cards)
  interactive?: boolean; // false: a still picture, no zoom or drag (farm cards); default true
};

/** A point inside the parcel for its label: the middle of its corners. */
export function centerOf(ring: LatLng[]): LatLng {
  const n = Math.max(ring.length, 1);
  return {
    latitude: ring.reduce((s, p) => s + p.latitude, 0) / n,
    longitude: ring.reduce((s, p) => s + p.longitude, 0) / n,
  };
}

/** The middle of the farm's outer box, for the farm tag. */
export function middleOf(points: LatLng[]): LatLng {
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  return {
    latitude: (Math.min(...lats) + Math.max(...lats)) / 2,
    longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2,
  };
}

// The farm shape on farm cards: plain white so it shows on the satellite picture.
export const OUTLINE_FILL = mapStyle.farmFill;

/** Fill colour, label border and opacity of a parcel on the map. */
export function paintOf(p: MapParcel, statusSolid: string, statusBorder: string, fillOpacity: number, noDataOpacity: number) {
  if (p.outlineOnly) return { solid: mapStyle.line, border: mapStyle.line, opacity: 0.08 };
  if (p.paint) return { solid: p.paint.solid, border: p.paint.border, opacity: fillOpacity };
  return { solid: statusSolid, border: statusBorder, opacity: p.status === "noData" ? noDataOpacity : fillOpacity };
}
