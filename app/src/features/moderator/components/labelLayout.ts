// Where each parcel's name tag goes on the farm map. Every parcel has its name, and the tag never hides
// its parcel's colour:
//   * on a parcel with room, just under the parcel's top edge, never in the middle;
//   * on a smaller one, just outside it: under, above or beside, where no other tag is and it can be seen.
// Worked out again whenever the map is zoomed.
import { centerOf, type MapParcel } from "./farmMapShared";
import type { LatLng } from "@/lib/geo";
import { shown } from "@/lib/names";
import type { Seen } from "@/lib/tiles";

export type Label = { x: number; y: number; short?: boolean }; // the middle of the tag, on the screen. short: no room for the second line
type Point = { x: number; y: number };
type Box = Point & { w: number; h: number }; // x, y: its middle

export const TAG_H = 24;
const TWO_LINES = 40; // a tag with the owner under the name
const EDGE = 4; // space between the tag and the parcel's edge

// Rough width of the tag: sign + padding + about 7.5 px per letter, capped like the tag itself.
export const TAG_MAX_W = 160;
const tagWidth = (label: string, sign: boolean) => Math.min(TAG_MAX_W, (sign ? 32 : 14) + label.length * 7.5);

/** How much of one box the other covers. */
const shared = (a: number, aw: number, b: number, bw: number) => Math.max(0, Math.min(aw, bw, (aw + bw) / 2 - Math.abs(a - b)));
const covered = (a: Box, b: Box) => shared(a.x, a.w, b.x, b.w) * shared(a.y, a.h, b.y, b.h);

/** Where a straight line through the ring is inside it: its longest piece. axis: the line runs along it. */
function longestInside(ring: Point[], axis: "x" | "y", at: number): [number, number] | null {
  const other = axis === "x" ? "y" : "x";
  const cuts: number[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (a[other] > at !== b[other] > at) cuts.push(a[axis] + ((at - a[other]) / (b[other] - a[other])) * (b[axis] - a[axis]));
  });
  cuts.sort((p, q) => p - q);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < cuts.length; i += 2) if (!best || cuts[i + 1] - cuts[i] > best[1] - best[0]) best = [cuts[i], cuts[i + 1]];
  return best;
}

/** The seen part of a map of this size, with a panel over its bottom or its side. */
export const seenOf = (w: number, h: number, bottomInset: number, endInset = 0, rtl = false): Seen => ({
  left: rtl ? endInset : 0,
  top: 0,
  right: rtl ? w : w - endInset,
  bottom: h - bottomInset - 18, // the credits' line
});

export function labelLayout(parcels: MapParcel[], project: (p: LatLng) => Point, seen: Seen): Record<string, Label | undefined> {
  const out: Record<string, Label | undefined> = {};
  const taken: Box[] = [];
  const small: { id: string; ring: Point[]; w: number; short: boolean }[] = [];
  for (const p of parcels) {
    const ring = p.boundary.map(project);
    if (ring.length < 3) continue;
    const sign = p.chosen || (!p.outlineOnly && !p.paint);
    const x = project(centerOf(p.boundary)).x;
    const down = longestInside(ring, "y", x);
    // Inside, if the parcel is tall and wide enough there to leave most of it free.
    // A parcel without a colour (the inspector's map) has nothing to hide, so its name may take more room.
    const room = p.outlineOnly ? 1.6 : 3.2;
    const inside = (label: string, h: number): (Box & { y: number }) | null => {
      if (!down || down[1] - down[0] < h + TAG_H * (room - 1)) return null;
      const w = tagWidth(label, sign);
      const y = down[0] + EDGE + h / 2;
      const across = longestInside(ring, "x", y);
      if (!across || across[1] - across[0] < w + 2 * EDGE) return null;
      return { x: Math.min(Math.max(x, across[0] + EDGE + w / 2), across[1] - EDGE - w / 2), y, w, h };
    };
    const name = shown(p.name);
    // With the owner under the name, where both fit; else the name alone.
    const two = p.sub ? inside(p.sub.length > name.length ? shown(p.sub) : name, TWO_LINES) : null;
    const tag = two ?? inside(name, TAG_H);
    if (tag) {
      out[p.id] = { x: tag.x, y: tag.y, ...(p.sub && !two ? { short: true } : null) };
      taken.push(tag);
    } else small.push({ id: p.id, ring, w: tagWidth(name, sign), short: !!p.sub });
  }
  // The others after them, so that they keep clear of the tags that have their place.
  for (const { id, ring, w, short } of small) {
    const xs = ring.map((q) => q.x);
    const ys = ring.map((q) => q.y);
    const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [x, y] = [(west + east) / 2, (north + south) / 2];
    // The first that is free: at the parcel's edges, then further and further away (a farm seen from very far).
    const places: Point[] = [0, 1, 2, 3].map((line) => line * (TAG_H + 2)).flatMap((far) => [
      { x, y: south + TAG_H / 2 + far },
      { x, y: north - TAG_H / 2 - far },
      { x: east + w / 2, y: y - far }, // beside, upwards: the panel is below
      { x: west - w / 2, y: y - far },
    ]);
    const middle = { x: (seen.left + seen.right) / 2, y: (seen.top + seen.bottom) / 2, w: seen.right - seen.left, h: seen.bottom - seen.top };
    const hidden = (at: Point) => {
      const tag = { ...at, w, h: TAG_H };
      return w * TAG_H - covered(tag, middle) + taken.reduce((sum, other) => sum + covered(tag, other), 0);
    };
    const best = places.reduce((a, b) => (hidden(b) < hidden(a) ? b : a));
    out[id] = short ? { ...best, short } : best;
    taken.push({ ...best, w, h: TAG_H });
  }
  return out;
}
