// Small geometry helpers. Fields are a few hundred metres across, so a flat
// "metres per degree" approximation around the field is accurate enough.

export type LatLng = { latitude: number; longitude: number };

const M_PER_DEG_LAT = 111_320;
const mPerDegLng = (lat: number) => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

/** Ray-casting test: is point p inside polygon poly? */
export function pointInPolygon(p: LatLng, poly: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const crosses =
      a.latitude > p.latitude !== b.latitude > p.latitude &&
      p.longitude < ((b.longitude - a.longitude) * (p.latitude - a.latitude)) / (b.latitude - a.latitude) + a.longitude;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** One Egyptian feddan is 4,200.83 m2 (0.42 ha); farm owners think in feddan. */
export const HA_PER_FEDDAN = 0.420083;

/** Area values for the "area" label: feddan first, hectares in brackets, one decimal each. */
export const areaLabelValues = (ha: number) => ({
  feddan: Math.round((ha / HA_PER_FEDDAN) * 10) / 10,
  ha: Math.round(ha * 10) / 10,
});

/** Polygon area in hectares (shoelace formula in local metres). */
export function areaHa(poly: LatLng[]): number {
  if (poly.length < 3) return 0;
  const lat0 = poly[0].latitude;
  const kx = mPerDegLng(lat0);
  let twice = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    twice +=
      poly[j].longitude * kx * (poly[i].latitude * M_PER_DEG_LAT) -
      poly[i].longitude * kx * (poly[j].latitude * M_PER_DEG_LAT);
  }
  return Math.abs(twice) / 2 / 10_000;
}

export type Square = {
  key: string;
  row: number;
  col: number;
  center: LatLng;
  corners: LatLng[];
};

export type Grid = {
  south: number;
  west: number;
  dLat: number; // degrees per square, north-south
  dLng: number; // degrees per square, east-west
  rows: number;
  cols: number;
  squares: Square[];
  byKey: Map<string, Square>;
};

/**
 * Cuts a field into squares of `sizeM` metres (10 m = one Sentinel-2 pixel).
 * A square belongs to the field when its centre is inside the boundary.
 */
export function makeGrid(poly: LatLng[], sizeM = 10): Grid {
  const lats = poly.map((p) => p.latitude);
  const lngs = poly.map((p) => p.longitude);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  const dLat = sizeM / M_PER_DEG_LAT;
  const dLng = sizeM / mPerDegLng((south + north) / 2);
  const rows = Math.ceil((north - south) / dLat);
  const cols = Math.ceil((east - west) / dLng);

  const squares: Square[] = [];
  const byKey = new Map<string, Square>();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const s = south + row * dLat;
      const w = west + col * dLng;
      const center = { latitude: s + dLat / 2, longitude: w + dLng / 2 };
      if (!pointInPolygon(center, poly)) continue;
      const sq: Square = {
        key: `${row}:${col}`,
        row,
        col,
        center,
        corners: [
          { latitude: s, longitude: w },
          { latitude: s + dLat, longitude: w },
          { latitude: s + dLat, longitude: w + dLng },
          { latitude: s, longitude: w + dLng },
        ],
      };
      squares.push(sq);
      byKey.set(sq.key, sq);
    }
  }
  return { south, west, dLat, dLng, rows, cols, squares, byKey };
}

/** The square under a tapped point, or the nearest one within `toleranceSquares` (fingers are wide). */
export function squareAt(grid: Grid, p: LatLng, toleranceSquares = 1): Square | undefined {
  const row = Math.floor((p.latitude - grid.south) / grid.dLat);
  const col = Math.floor((p.longitude - grid.west) / grid.dLng);
  const exact = grid.byKey.get(`${row}:${col}`);
  if (exact) return exact;
  for (let r = row - toleranceSquares; r <= row + toleranceSquares; r++) {
    for (let c = col - toleranceSquares; c <= col + toleranceSquares; c++) {
      const near = grid.byKey.get(`${r}:${c}`);
      if (near) return near;
    }
  }
  return undefined;
}

/** Distance in metres between two nearby points (flat approximation). */
export function distanceM(a: LatLng, b: LatLng): number {
  const dy = (a.latitude - b.latitude) * M_PER_DEG_LAT;
  const dx = (a.longitude - b.longitude) * mPerDegLng((a.latitude + b.latitude) / 2);
  return Math.hypot(dx, dy);
}

/** The square whose centre is nearest to a tapped point, if within `maxM` metres (fingers are wide). */
export function nearestSquare<T extends { center: LatLng }>(squares: T[], p: LatLng, maxM = 12): T | undefined {
  let best: T | undefined;
  let bestD = maxM;
  for (const sq of squares) {
    const d = distanceM(sq.center, p);
    if (d <= bestD) {
      best = sq;
      bestD = d;
    }
  }
  return best;
}

/** How far a point is from a shape, in metres. 0 = inside. */
export function metresFrom(p: LatLng, poly: LatLng[]): number {
  if (poly.length < 3) return Infinity;
  if (pointInPolygon(p, poly)) return 0;
  const kx = mPerDegLng(p.latitude);
  const at = poly.map((q) => ({ x: (q.longitude - p.longitude) * kx, y: (q.latitude - p.latitude) * M_PER_DEG_LAT }));
  let best = Infinity;
  for (let i = 0, j = at.length - 1; i < at.length; j = i++) {
    const [a, b] = [at[j], at[i]];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a.x + t * dx, a.y + t * dy));
  }
  return best;
}
