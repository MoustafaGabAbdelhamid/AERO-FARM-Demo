// Keeps a phone map on the parcel or farm: the user can zoom in and move around inside it,
// but can't wander off to explore the rest of the world. If the map is dragged away or zoomed
// out too far, it slides back.
import type MapView from "react-native-maps";
import type { Region } from "react-native-maps";

import type { LatLng } from "./geo";

// How much room around the shape is allowed, as a share of its size.
const MARGIN = 0.6;
// The furthest zoom-out allowed, as a multiple of the shape's size.
const MAX_ZOOM_OUT = 3;

export function boundsOf(points: LatLng[]) {
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  return { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lngs), east: Math.max(...lngs) };
}

/** Where a map starts: on the shape, with some room around it. Without it the map starts far away. */
export function startRegion(points: LatLng[]): Region | undefined {
  if (points.length === 0) return undefined;
  const b = boundsOf(points);
  return {
    latitude: (b.south + b.north) / 2,
    longitude: (b.west + b.east) / 2,
    latitudeDelta: Math.max(b.north - b.south, 0.0005) * 1.6,
    longitudeDelta: Math.max(b.east - b.west, 0.0005) * 1.6,
  };
}

/**
 * The region to move back to, or null when the map is still on the shape.
 * covered: the share of the map's height that a panel covers. The shape is framed above the panel, so the
 * middle of the map may lie further south.
 */
export function regionBackInside(region: Region, points: LatLng[], covered = 0): Region | null {
  if (points.length === 0) return null;
  const b = boundsOf(points);
  // Small parcels: allow at least ~150 m of room so the map isn't locked tight.
  const h = Math.max(b.north - b.south, 0.0015);
  const w = Math.max(b.east - b.west, 0.0015);
  const longest = Math.max(h, w); // a phone is tall: a wide parcel needs much height to fit its width

  const latDelta = Math.min(region.latitudeDelta, (longest * MAX_ZOOM_OUT * 1.5) / (1 - covered / 2));
  const lngDelta = Math.min(region.longitudeDelta, longest * MAX_ZOOM_OUT);
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const lat = clamp(region.latitude, b.south - h * MARGIN - (latDelta * covered) / 2, b.north + h * MARGIN);
  const lng = clamp(region.longitude, b.west - w * MARGIN, b.east + w * MARGIN);

  const moved =
    latDelta < region.latitudeDelta * 0.99 ||
    lngDelta < region.longitudeDelta * 0.99 ||
    lat !== region.latitude ||
    lng !== region.longitude;
  return moved ? { latitude: lat, longitude: lng, latitudeDelta: latDelta, longitudeDelta: lngDelta } : null;
}

/** Call from onRegionChangeComplete: slides the map back onto the shape when needed. */
export function keepInside(map: MapView | null, region: Region, points: LatLng[], covered = 0) {
  const back = regionBackInside(region, points, covered);
  if (back) map?.animateToRegion(back, 250);
}
