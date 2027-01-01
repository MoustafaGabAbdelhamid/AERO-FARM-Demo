// The satellite pictures of our own maps (the website's, and Android's without Google), cut into tiles.
import type { LatLng } from "@/lib/geo";

export const TILE = 256;
export const DEEPEST = 18; // the pictures of farmland end here; closer than this they are only drawn larger
export const CREDIT = "Esri, Maxar, Earthstar Geographics";
const TILES = process.env.EXPO_PUBLIC_MAP_TILES ?? "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
export const tileAt = (z: number, x: number, y: number) => TILES.replace("{z}", String(z)).replace("{y}", String(y)).replace("{x}", String(x));

export type Place = { x: number; y: number }; // the world as a square from 0 to 1, as map tiles are cut
export type Look = { middle: Place; zoom: number };
export type ToScreen = (p: LatLng) => Place;
/** The part of a map's drawing that can be seen: not under a panel or the credits. */
export type Seen = { left: number; top: number; right: number; bottom: number };

export const between = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
export const world = (p: LatLng): Place => {
  const s = Math.sin((p.latitude * Math.PI) / 180);
  return { x: (p.longitude + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};
export const earth = (p: Place): LatLng => ({ longitude: p.x * 360 - 180, latitude: (Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y))) * 180) / Math.PI });
export const areaOf = (points: LatLng[]) => {
  const all = points.map(world);
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  return { west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...ys), south: Math.max(...ys) };
};

/** Every tile that is needed for a box of this size, at the nearest whole zoom, with its place in the box. */
export function tilesFor(look: Look, size: { w: number; h: number }) {
  const scale = TILE * 2 ** look.zoom;
  const z = between(Math.round(look.zoom), 1, DEEPEST);
  const count = 2 ** z;
  const px = scale / count; // how large one tile is drawn
  const [left, top] = [look.middle.x * count - size.w / 2 / px, look.middle.y * count - size.h / 2 / px];
  const out: { key: string; uri: string; left: number; top: number; size: number }[] = [];
  if (size.w > 0)
    for (let y = Math.max(0, Math.floor(top)); y <= Math.min(count - 1, Math.floor(top + size.h / px)); y++)
      for (let x = Math.floor(left); x <= Math.floor(left + size.w / px); x++)
        out.push({ key: `${z}/${y}/${x}`, uri: tileAt(z, x, y), left: Math.round((x - left) * px), top: Math.round((y - top) * px), size: Math.ceil(px) + 1 });
  return out;
}
