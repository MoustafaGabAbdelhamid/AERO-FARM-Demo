// Gets the real Sentinel-2 pictures of the farms and reads the light values of every 10 m square. The
// database's model (for now a stand-in) turns them into results.
//
// The pictures are open files (Sentinel-2 L2A on AWS, listed by Earth Search): no account or key. When that
// source doesn't answer, the same pictures are read from a second one, Microsoft's Planetary Computer. Only a
// rough area (0.1 degree, about 10 km) is sent to find them; the parcels' shapes never leave our server.
import { fromUrl } from "geotiff";

import { owner } from "./db.ts";
import { png } from "./png.ts";

type Source = { name: string; search: string; band: (name: string) => string; key?: () => Promise<string>; darker: (s: Scene) => number };
const BANDS: Record<string, string> = { blue: "B02", green: "B03", red: "B04", rededge1: "B05", rededge2: "B06", rededge3: "B07", nir: "B08", nir08: "B8A", swir16: "B11", swir22: "B12", scl: "SCL", visual: "visual" };
export const SOURCES: Source[] = [
  { name: "earth-search", search: process.env.SATELLITE_SEARCH ?? "https://earth-search.aws.element84.com/v1/search", band: (b) => b, darker: () => 0 },
  {
    name: "planetary-computer",
    search: process.env.SATELLITE_SEARCH_2 ?? "https://planetarycomputer.microsoft.com/api/stac/v1/search",
    band: (b) => BANDS[b]!,
    // Its files are open to everybody, with a key for one hour that anybody may ask for.
    key: async () => {
      const res = await fetch("https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-2-l2a", { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`token ${res.status}`);
      return ((await res.json()) as { token: string }).token;
    },
    // Since 2022 the light values are stored 1000 too high. The first source has taken that off already.
    darker: (s) => (Number(s.properties["s2:processing_baseline"] ?? 0) >= 4 ? 1000 : 0),
  },
];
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
async function findScenes(source: Source, area: Box, week: string): Promise<[string, Scene[]][]> {
  const from = new Date(`${week}T00:00:00Z`);
  const to = new Date(from.getTime() + 7 * 86_400_000 - 1000);
  const res = await fetch(source.search, {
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
async function readFarm(source: Source, key: string, scenes: Scene[], band: string, parts: Part[], total: number): Promise<number[]> {
  const out = new Array<number>(total).fill(0);
  for (const part of parts) {
    const values = await retry(() => readBand(source, key, scenes.filter((s) => zoneOf(s) === part.zone), band, part.squares, part.box));
    part.places.forEach((place, i) => (out[place] = values[i]!));
  }
  return out;
}

/** One band's value under every square (0 = no value), from the tiles of one day. */
async function readBand(source: Source, key: string, scenes: Scene[], band: string, squares: Squares, box: Box): Promise<number[]> {
  const out = new Array<number>(squares.length).fill(0);
  for (const scene of scenes) {
    const asset = scene.assets[source.band(band)];
    const less = band === "scl" ? 0 : source.darker(scene);
    if (!asset) continue;
    // Skip a tile that doesn't touch the farm, without opening it.
    const t = asset["proj:transform"];
    const shape = asset["proj:shape"];
    if (t && shape) {
      const [west, north, east, south] = [t[2]!, t[5]!, t[2]! + t[0]! * shape[1]!, t[5]! + t[4]! * shape[0]!];
      if (box[0] >= east || box[2] <= west || box[1] >= north || box[3] <= south) continue;
    }
    const signal = AbortSignal.timeout(60_000);
    const image = await (await fromUrl(key ? `${asset.href}?${key}` : asset.href, {}, signal)).getImage();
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
      if (cx >= 0 && cy >= 0 && cx < width && cy < y1 - y0) {
        const v = values![cy * width + cx]!;
        out[i] = v > 0 ? Math.max(1, v - less) : 0; // 0 means "no value" and must stay so
      }
    });
  }
  return out;
}

const MARGIN = 0.004; // degrees around the farm, about 400 m
const MOST_DOTS = 500; // on the longest side

/** The farm as the satellite saw it, straightened to north, about 10 m for each dot. */
async function savePicture(source: Source, key: string, scenes: Scene[], day: string, farmId: string): Promise<void> {
  const [f] = await owner(
    `select extensions.st_ymin(b) - $2 as south, extensions.st_xmin(b) - $2 as west, extensions.st_ymax(b) + $2 as north, extensions.st_xmax(b) + $2 as east from (select extensions.st_extent(boundary) as b from public.parcels where farm_id = $1) x`,
    [farmId, MARGIN],
  );
  const { south, west, north, east } = f as { south: number; west: number; north: number; east: number };
  const tall = (north - south) * 111_320;
  const wide = (east - west) * 111_320 * Math.cos((south * Math.PI) / 180);
  const step = Math.max(10, Math.max(tall, wide) / MOST_DOTS);
  const [w, h] = [Math.round(wide / step), Math.round(tall / step)];
  const rgb = new Uint8Array(w * h * 3);
  let filled = 0;
  for (const scene of scenes) {
    const asset = scene.assets[source.band("visual")];
    if (!asset || filled === w * h) continue;
    // The corners in the tile's own coordinates; between them a straight line is exact enough for one farm.
    const [c] = await owner(
      `select json_agg(json_build_array(extensions.st_x(p), extensions.st_y(p)) order by n) as at from (
         select n, extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(x, y), 4326), $5::int) as p from (values (1, $1::float8, $4::float8), (2, $3, $4), (3, $1, $2), (4, $3, $2)) as v (n, x, y)) q`,
      [west, south, east, north, zoneOf(scene)],
    );
    const [nw, ne, sw, se] = c!.at as [number, number][] as [[number, number], [number, number], [number, number], [number, number]];
    const signal = AbortSignal.timeout(60_000);
    const image = await (await fromUrl(key ? `${asset.href}?${key}` : asset.href, {}, signal)).getImage();
    const [left, top] = image.getOrigin() as [number, number];
    const size = image.getResolution()[0]!;
    const xs = [nw[0], ne[0], sw[0], se[0]];
    const ys = [nw[1], ne[1], sw[1], se[1]];
    const x0 = Math.max(0, Math.floor((Math.min(...xs) - left) / size));
    const y0 = Math.max(0, Math.floor((top - Math.max(...ys)) / size));
    const x1 = Math.min(image.getWidth(), Math.ceil((Math.max(...xs) - left) / size) + 1);
    const y1 = Math.min(image.getHeight(), Math.ceil((top - Math.min(...ys)) / size) + 1);
    if (x1 <= x0 || y1 <= y0) continue;
    const bands = (await image.readRasters({ window: [x0, y0, x1, y1], signal })) as unknown as ArrayLike<number>[];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [u, v] = [(x + 0.5) / w, (y + 0.5) / h];
        const mix = (i: 0 | 1) => (nw[i] * (1 - u) + ne[i] * u) * (1 - v) + (sw[i] * (1 - u) + se[i] * u) * v;
        const [px, py] = [Math.floor((mix(0) - left) / size) - x0, Math.floor((top - mix(1)) / size) - y0];
        const to = (y * w + x) * 3;
        if (px < 0 || py < 0 || px >= x1 - x0 || py >= y1 - y0 || rgb[to]! + rgb[to + 1]! + rgb[to + 2]! > 0) continue;
        const from = py * (x1 - x0) + px;
        for (let b = 0; b < 3; b++) rgb[to + b] = bands[b]![from]!;
        if (rgb[to]! + rgb[to + 1]! + rgb[to + 2]! > 0) filled++;
      }
  }
  if (filled < w * h * 0.8) return; // half a picture would be taken for the ground
  await owner(
    `insert into public.farm_pictures (farm_id, day, south, west, north, east, image) values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (farm_id) do update set day = excluded.day, south = excluded.south, west = excluded.west, north = excluded.north, east = excluded.east, image = excluded.image where excluded.day >= farm_pictures.day`,
    [farmId, day, south, west, north, east, png(w, h, rgb)],
  );
}

type Read = "read" | "have" | "cloudy" | "none";

/** Reads one week of one farm, from the second source if the first fails. The results stay hidden until the farm's job is finished. */
export async function readWeek(farmId: string, week: string, sources = SOURCES): Promise<Read> {
  let first: unknown;
  for (const source of sources) {
    try {
      return await readFrom(source, farmId, week);
    } catch (e) {
      console.error(`pictures: ${source.name} failed for ${week}:`, (e as Error).message);
      first ??= e;
    }
  }
  throw first;
}

async function readFrom(source: Source, farmId: string, week: string): Promise<Read> {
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

  const days = await retry(() => findScenes(source, area, week));
  if (days.length === 0) return "none";
  const key = source.key ? await retry(source.key) : "";

  // The clearest day of the week (the newest, if several are as clear).
  let best: { day: string; scenes: Scene[]; ground: number[]; clear: number } | null = null;
  for (const [day, scenes] of days) {
    const ground = await readFarm(source, key, scenes, "scl", parts, squares.length);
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
        const light = await readFarm(source, key, scenes, band, parts, squares.length);
        await owner("select public.sat_band($1, $2, $3)", [run, band, light]);
      }),
    );

  await savePicture(source, key, scenes, best.day, farmId).catch((e) => console.error("pictures: no farm picture:", (e as Error).message)); // only for the map without internet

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
