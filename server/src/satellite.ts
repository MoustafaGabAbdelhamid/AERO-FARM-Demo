// Gets the real Sentinel-2 pictures of the farms and reads the light values of every 10 m square. The
// database's model (for now a stand-in) turns them into results.
//
// The pictures are open files (Sentinel-2 L2A on AWS, listed by Earth Search): no account or key. Only a
// rough area (0.1 degree, about 10 km) is sent to find them; the parcels' shapes never leave our server.
import { fromUrl } from "geotiff";

import { owner } from "./db.ts";

const SEARCH = process.env.SATELLITE_SEARCH ?? "https://earth-search.aws.element84.com/v1/search";
// The bands, a few at a time (the first four are 10 m, the others 20 m).
const PARTS = [["blue", "green"], ["red", "nir"], ["rededge1", "rededge2", "rededge3"], ["nir08", "swir16", "swir22"]];
// The satellite's own ground map (SCL): dark ground, plants, bare ground, water, unclassified. All other
// classes are clouds, cloud shadows, snow or faulty light values.
const CLEAR = new Set([2, 4, 5, 6, 7]);
const MIN_CLEAR = 0.5; // a picture is used when at least half of the farm is clear
const SQUARES_AT_ONCE = 6000;

type Squares = [number, number, number][]; // the parcel's place in the list, x, y
type Farm = { parcels: { id: string; zone: number }[] | null; squares: Squares | null };
type Scene = { id: string; properties: Record<string, unknown>; assets: Record<string, { href: string; "proj:transform"?: number[]; "proj:shape"?: number[] }> };
type Box = [number, number, number, number];

async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await work();
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
}

/** The week's pictures of the area, grouped by day, newest day first. */
async function findScenes(area: Box, week: string): Promise<[string, Scene[]][]> {
  const from = new Date(`${week}T00:00:00Z`);
  const to = new Date(from.getTime() + 7 * 86_400_000 - 1000);
  const res = await fetch(SEARCH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ collections: ["sentinel-2-l2a"], bbox: area, datetime: `${from.toISOString()}/${to.toISOString()}`, limit: 100 }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const { features } = (await res.json()) as { features: Scene[] };
  const days = new Map<string, Scene[]>();
  for (const s of features) {
    const day = String(s.properties.datetime).slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  return [...days].sort((a, b) => b[0].localeCompare(a[0]));
}

const zoneOf = (s: Scene) => Number(s.properties["proj:epsg"] ?? String(s.properties["proj:code"]).split(":")[1]);

/** The part of the farm in one map zone: which squares, and the box around them. */
type Part = { zone: number; places: number[]; squares: Squares; box: Box };

/** One band's value under every square of the farm. Each part is read from the tiles of its own map zone. */
async function readFarm(scenes: Scene[], band: string, parts: Part[], total: number): Promise<number[]> {
  const out = new Array<number>(total).fill(0);
  for (const part of parts) {
    const values = await retry(() => readBand(scenes.filter((s) => zoneOf(s) === part.zone), band, part.squares, part.box));
    part.places.forEach((place, i) => (out[place] = values[i]!));
  }
  return out;
}

/** One band's value under every square (0 = no value), from the tiles of one day. */
async function readBand(scenes: Scene[], band: string, squares: Squares, box: Box): Promise<number[]> {
  const out = new Array<number>(squares.length).fill(0);
  for (const scene of scenes) {
    const asset = scene.assets[band];
    if (!asset) continue;
    // Skip a tile that doesn't touch the farm, without opening it.
    const t = asset["proj:transform"];
    const shape = asset["proj:shape"];
    if (t && shape) {
      const [west, north, east, south] = [t[2]!, t[5]!, t[2]! + t[0]! * shape[1]!, t[5]! + t[4]! * shape[0]!];
      if (box[0] >= east || box[2] <= west || box[1] >= north || box[3] <= south) continue;
    }
    const signal = AbortSignal.timeout(60_000);
    const image = await (await fromUrl(asset.href, {}, signal)).getImage();
    const [west, north] = image.getOrigin() as [number, number];
    const size = image.getResolution()[0]!;
    const x0 = Math.max(0, Math.floor((box[0] - west) / size));
    const y0 = Math.max(0, Math.floor((north - box[3]) / size));
    const x1 = Math.min(image.getWidth(), Math.ceil((box[2] - west) / size));
    const y1 = Math.min(image.getHeight(), Math.ceil((north - box[1]) / size));
    if (x1 <= x0 || y1 <= y0) continue;
    const [values] = (await image.readRasters({ window: [x0, y0, x1, y1], signal })) as unknown as ArrayLike<number>[];
    const width = x1 - x0;
    squares.forEach(([, x, y], i) => {
      if (out[i]) return;
      const cx = Math.floor((x - west) / size) - x0;
      const cy = Math.floor((north - y) / size) - y0;
      if (cx >= 0 && cy >= 0 && cx < width && cy < y1 - y0) out[i] = values![cy * width + cx]!;
    });
  }
  return out;
}

/** Reads one week of one farm. The results stay hidden until the farm's job is finished. */
export async function readWeek(farmId: string, week: string): Promise<"read" | "have" | "cloudy" | "none"> {
  const [row] = await owner("select public.sat_squares($1) as farm", [farmId]);
  const { parcels, squares } = row!.farm as Farm;
  if (!squares?.length || !parcels) return "none"; // every parcel is too small: there is nothing to read
  const [middle] = await owner(
    "select min(extensions.st_y(centroid)) as south, max(extensions.st_y(centroid)) as north, min(extensions.st_x(centroid)) as west, max(extensions.st_x(centroid)) as east from public.parcels where farm_id = $1",
    [farmId],
  );
  const { south, north, west, east } = middle!;
  const area: Box = [Math.floor(west * 10) / 10, Math.floor(south * 10) / 10, Math.ceil(east * 10) / 10, Math.ceil(north * 10) / 10];
  // A farm can lie on both sides of a map zone border, such as 30° E. Each side has its own coordinates.
  const parts: Part[] = [...new Set(parcels.map((p) => p.zone))].map((zone) => ({ zone, places: [], squares: [], box: [Infinity, Infinity, -Infinity, -Infinity] }));
  squares.forEach((square, place) => {
    const part = parts.find((p) => p.zone === parcels[square[0]]!.zone)!;
    const [, x, y] = square;
    part.places.push(place);
    part.squares.push(square);
    part.box = [Math.min(part.box[0], x - 5), Math.min(part.box[1], y - 5), Math.max(part.box[2], x + 5), Math.max(part.box[3], y + 5)];
  });

  const days = await retry(() => findScenes(area, week));
  if (days.length === 0) return "none";

  // The clearest day of the week (the newest, if several are as clear).
  let best: { day: string; scenes: Scene[]; ground: number[]; clear: number } | null = null;
  for (const [day, scenes] of days) {
    const ground = await readFarm(scenes, "scl", parts, squares.length);
    const clear = ground.reduce((n, v) => n + (CLEAR.has(v) ? 1 : 0), 0) / squares.length;
    if (!best || clear > best.clear + 0.02) best = { day, scenes, ground, clear };
    if (clear > 0.97) break; // clear enough: no need to open the older pictures
  }
  if (!best || best.clear < MIN_CLEAR) {
    await owner("insert into public.cloudy_weeks (farm_id, week_start) values ($1, $2) on conflict do nothing", [farmId, week]);
    return "cloudy";
  }
  await owner("delete from public.cloudy_weeks where farm_id = $1 and week_start = $2", [farmId, week]);

  const [started] = await owner("select public.sat_start($1, $2, $3) as run", [farmId, best.day, best.ground]);
  const run = started!.run as string | null;
  if (!run) return "have"; // this picture, or the real model's result, is already there
  const { scenes } = best;
  for (const part of PARTS)
    await Promise.all(
      part.map(async (band) => {
        const light = await readFarm(scenes, band, parts, squares.length);
        await owner("select public.sat_band($1, $2, $3)", [run, band, light]);
      }),
    );

  // Work out the results, whole parcels, a few thousand squares at a time.
  const sizes = new Array<number>(parcels.length).fill(0);
  for (const [n] of squares) sizes[n]!++;
  let group: string[] = [];
  let size = 0;
  for (let n = 0; n <= parcels.length; n++) {
    if (group.length > 0 && (n === parcels.length || size + sizes[n]! > SQUARES_AT_ONCE)) {
      await owner("select public.sat_store($1, $2)", [run, group]);
      group = [];
      size = 0;
    }
    if (n < parcels.length) {
      group.push(parcels[n]!.id);
      size += sizes[n]!;
    }
  }
  return "read";
}
