// The iPhone map reports one finger tap several times: once for every shape under the finger (the
// square, the lines of the parcel's edge, a mark) and once for the map itself, all at the same point.
// This says whether a report is a new tap, so a tap that switches something on doesn't switch it off.
import type { LatLng } from "./geo";

const SAME_POINT = 1e-7; // degrees: about 1 cm
const SAME_TAP_MS = 1000;

export function newTapFilter() {
  let last: (LatLng & { at: number }) | null = null;
  return (p: LatLng, now = Date.now()): boolean => {
    const repeated =
      last !== null &&
      now - last.at < SAME_TAP_MS &&
      Math.abs(last.latitude - p.latitude) < SAME_POINT &&
      Math.abs(last.longitude - p.longitude) < SAME_POINT;
    if (!repeated) last = { latitude: p.latitude, longitude: p.longitude, at: now };
    return !repeated;
  };
}
