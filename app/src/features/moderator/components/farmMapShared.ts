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
  // Giving parcels: how full the colour is, a thicker border, a tick, and the owner under the name.
  opacity?: number;
  strong?: boolean;
  chosen?: boolean;
  sub?: string;
};

export type FarmMapProps = {
  parcels: MapParcel[];
  onPressParcel?: (id: string) => void;
  showLabels?: boolean; // the name on each parcel
  marks?: MapMark[]; // squares on top of the parcels, e.g. the ones to visit
  squares?: { corners: LatLng[]; status: Status }[]; // in the browser only: the parcels drawn as their squares
  showMe?: boolean; // the person's own position as a dot
  bottomInset?: number; // space covered by a panel, so the farm is framed above it
  endInset?: number; // the same for a panel at the side, on a wide screen
  farmId?: string; // for its own small picture, without internet
  selected?: string; // the parcel chosen in the list beside the map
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

/** Fill colour, label border and opacity of a parcel on the map. */
export function paintOf(p: MapParcel, statusSolid: string, statusBorder: string, fillOpacity: number, noDataOpacity: number) {
  if (p.outlineOnly) return { solid: mapStyle.line, border: mapStyle.line, opacity: 0.08 };
  if (p.paint) return { solid: p.paint.solid, border: p.paint.border, opacity: p.opacity ?? fillOpacity };
  return { solid: statusSolid, border: statusBorder, opacity: p.status === "noData" ? noDataOpacity : fillOpacity };
}
