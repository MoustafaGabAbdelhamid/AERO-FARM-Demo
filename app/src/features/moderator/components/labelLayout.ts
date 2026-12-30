// Decides how each parcel's name tag is drawn on the farm map, so it never hides the parcel's colour:
//   * the tag sits just under the parcel's top edge, never in the middle;
//   * it stays small next to the parcel: icon + name on a big parcel, only the icon on a smaller
//     one, nothing when the parcel is too small on the screen. Zooming in brings the tags back.
// Worked out again whenever the map is zoomed.
import { centerOf, type MapParcel } from "./farmMapShared";
import type { LatLng } from "@/lib/geo";
import { shown } from "@/lib/names";

export type LabelMode = "full" | "icon";
export type Label = { mode: LabelMode; size: number; x: number; y: number }; // x, y: middle of the tag, on the screen
type Point = { x: number; y: number };

export const TAG_H = 24;
const EDGE = 4; // space between the tag and the parcel's edge

// Rough width of the full tag: sign + padding + about 7.5 px per letter, capped like the tag itself.
const tagWidth = (label: string, sign: boolean) => Math.min(130, (sign ? 32 : 14) + label.length * 7.5);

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

export function labelLayout(parcels: MapParcel[], project: (p: LatLng) => Point): Record<string, Label | undefined> {
  const out: Record<string, Label | undefined> = {};
  for (const p of parcels) {
    const ring = p.boundary.map(project);
    if (ring.length < 3) continue;
    const x = project(centerOf(p.boundary)).x;
    const down = longestInside(ring, "y", x);
    if (!down) continue;
    const height = down[1] - down[0];
    // The tag at a height, if the parcel is wide enough there to leave most of it free.
    // A parcel without a colour (the inspector's map) has nothing to hide, so its name may take more room.
    const room = p.outlineOnly ? 1.6 : 3.2;
    const place = (w: number, h: number): Point | null => {
      if (height < h * room) return null;
      const y = down[0] + EDGE + h / 2;
      const across = longestInside(ring, "x", y);
      if (!across || across[1] - across[0] < w + 2 * EDGE) return null;
      return { x: Math.min(Math.max(x, across[0] + EDGE + w / 2), across[1] - EDGE - w / 2), y };
    };
    const tag = place(tagWidth(shown(p.name), !p.outlineOnly && !p.paint), TAG_H);
    if (tag) {
      out[p.id] = { mode: "full", size: TAG_H, ...tag };
      continue;
    }
    for (const size of [22, 18, 14]) {
      const icon = place(size * 1.6, size);
      if (icon) {
        out[p.id] = { mode: "icon", size, ...icon };
        break;
      }
    }
  }
  return out;
}
