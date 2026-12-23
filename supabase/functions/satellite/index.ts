// satellite: gets the REAL Sentinel-2 pictures of the farms, reads the light values of every 10 m
// square, and hands them to the database, where the model (for now a stand-in) turns them into results.
//
// It works alone in the cloud. The database wakes it ({ work: true }) when the admin asks for
// pictures, when something was left unfinished, and once a day (see the satellite_jobs migration).
// Only the database knows the secret key (x-satellite-key) it must be called with.
//
// The cloud gives one request only about 2 seconds of computing, so the worker does no heavy work
// itself: it calls this same function again for each short step:
//   { farmId, week: "YYYY-MM-DD" (a Monday) }  -> finds the week's clearest picture. Oldest week first.
//        { result: "reading", run, parts }  now every part is read (side by side), then stored
//        { result: "have" }     this picture (or the real model's result) is already there
//        { result: "cloudy" }   every picture of that week has clouds over most of the farm
//        { result: "none" }     the satellite took no picture that week (yet)
//   { farmId, run, part: 0.. }                 -> reads some of the picture's bands
//   { farmId, run, store: true }               -> works out the week's results (still hidden)
//   { farmId, finish: true }                   -> shows all new weeks and makes the alerts
//
// The pictures are open files (Sentinel-2 L2A on AWS, listed by Earth Search): no account or key.
// Only a rough area (0.1 degree, about 10 km) is sent to find them; the parcels' shapes never leave
// our server.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { addDecoder, BaseDecoder, fromUrl } from "geotiff";

const SEARCH = "https://earth-search.aws.element84.com/v1/search";
// The bands, in parts of about the same size (the first four are 10 m, the others 20 m).
const PARTS = [["blue"], ["green"], ["red"], ["nir"], ["rededge1", "rededge2", "rededge3"], ["nir08", "swir16", "swir22"]];
// The satellite's own ground map (SCL): dark ground, plants, bare ground, water, unclassified.
// All other classes are clouds, cloud shadows, snow or faulty light values.
const CLEAR = new Set([2, 4, 5, 6, 7]);
const MIN_CLEAR = 0.5; // a picture is used when at least half of the farm is clear
const SQUARES_PER_CALL = 6000;

type Farm = { epsg: number | null; parcels: string[] | null; squares: [number, number, number][] | null };
type Scene = {
  id: string;
  properties: Record<string, unknown>;
  assets: Record<string, { href: string; "proj:transform"?: number[]; "proj:shape"?: number[] }>;
};
type Box = [number, number, number, number];

// Unpack the files with the built-in (fast) unzipper instead of the library's own.
addDecoder([8, 32946], () =>
  Promise.resolve(
    class extends BaseDecoder {
      decodeBlock(buffer: ArrayBuffer): Promise<ArrayBuffer> {
        return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
      }
    },
  ),
);

// A round stops taking new weeks after this long (the cloud ends a request after 150 seconds).
const ROUND_MS = 70_000;

const fail = (status: number, error: string) => Response.json({ error }, { status });

async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await work();
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
}

/** The week's pictures of the area, grouped by day, newest day first. */
async function findScenes(area: Box, week: string, epsg: number): Promise<[string, Scene[]][]> {
  const from = new Date(`${week}T00:00:00Z`);
  const to = new Date(from.getTime() + 7 * 86_400_000 - 1000);
  const res = await fetch(SEARCH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      collections: ["sentinel-2-l2a"],
      bbox: area,
      datetime: `${from.toISOString()}/${to.toISOString()}`,
      limit: 100,
    }),
  });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const { features } = (await res.json()) as { features: Scene[] };
  const days = new Map<string, Scene[]>();
  for (const s of features) {
    if ((s.properties["proj:epsg"] ?? Number(String(s.properties["proj:code"]).split(":")[1])) !== epsg) continue;
    const day = String(s.properties.datetime).slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  return [...days].sort((a, b) => b[0].localeCompare(a[0]));
}

/** One band's value under every square (0 = no value), from the tiles of one day. */
async function readBand(scenes: Scene[], band: string, squares: Farm["squares"] & object, box: Box): Promise<Uint16Array> {
  const out = new Uint16Array(squares.length);
  for (const scene of scenes) {
    const asset = scene.assets[band];
    if (!asset) continue;
    // Skip a tile that doesn't touch the farm, without opening it.
    const t = asset["proj:transform"];
    const shape = asset["proj:shape"];
    if (t && shape) {
      const [west, north, east, south] = [t[2], t[5], t[2] + t[0] * shape[1], t[5] + t[4] * shape[0]];
      if (box[0] >= east || box[2] <= west || box[1] >= north || box[3] <= south) continue;
    }
    const image = await (await fromUrl(asset.href)).getImage();
    const [west, north] = image.getOrigin();
    const size = image.getResolution()[0];
    const x0 = Math.max(0, Math.floor((box[0] - west) / size));
    const y0 = Math.max(0, Math.floor((north - box[3]) / size));
    const x1 = Math.min(image.getWidth(), Math.ceil((box[2] - west) / size));
    const y1 = Math.min(image.getHeight(), Math.ceil((north - box[1]) / size));
    if (x1 <= x0 || y1 <= y0) continue;
    const [values] = (await image.readRasters({ window: [x0, y0, x1, y1] })) as unknown as ArrayLike<number>[];
    const width = x1 - x0;
    for (let i = 0; i < squares.length; i++) {
      if (out[i]) continue;
      const cx = Math.floor((squares[i][1] - west) / size) - x0;
      const cy = Math.floor((north - squares[i][2]) / size) - y0;
      if (cx >= 0 && cy >= 0 && cx < width && cy < y1 - y0) out[i] = values[cy * width + cx];
    }
  }
  return out;
}

type Admin = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};
type StepAnswer = { result?: string; run?: string; parts?: number; weeks?: number };

/** One round: takes jobs and reads their weeks until the time is nearly up. */
async function work(admin: Admin, headers: Record<string, string>): Promise<void> {
  const started = Date.now();
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  const step = (body: Record<string, unknown>) =>
    retry(async () => {
      const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/satellite`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      const answer = await res.json();
      if (!res.ok) throw new Error(`step ${JSON.stringify(body)}: ${res.status} ${JSON.stringify(answer)}`);
      return answer as StepAnswer;
    });

  for (;;) {
    const job = (await rpc("sat_claim")) as { farm: string; weeks: string[] } | null;
    if (!job) return;
    const farmId = job.farm;
    try {
      for (const week of job.weeks) {
        if (Date.now() - started > ROUND_MS) {
          await rpc("sat_next_round", { p_farm: farmId });
          return;
        }
        const found = await step({ farmId, week });
        if (found.result === "reading") {
          const { run, parts = 0 } = found;
          await Promise.all(Array.from({ length: parts }, (_, part) => step({ farmId, run, part })));
          await step({ farmId, run, store: true });
        }
        await rpc("sat_week_done", { p_farm: farmId, p_week: week });
      }
      const { weeks = 0 } = await step({ farmId, finish: true });
      await rpc("sat_job_done", { p_farm: farmId, p_new: weeks });
    } catch (e) {
      console.error("satellite job", farmId, e);
      await rpc("sat_job_failed", { p_farm: farmId });
      return; // the scheduler tries again in a minute or two
    }
  }
}

export default {
  fetch: withSupabase({ auth: "publishable" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "bad_request");
    const admin = ctx.supabaseAdmin;
    const key = req.headers.get("x-satellite-key") ?? "";
    const { data: allowed } = key ? await admin.rpc("sat_key_ok", { p_key: key }) : { data: false };
    if (allowed !== true) return fail(401, "not_allowed");

    let body: { work?: unknown; farmId?: unknown; week?: unknown; run?: unknown; part?: unknown; store?: unknown; finish?: unknown };
    try {
      body = await req.json();
    } catch {
      return fail(400, "bad_request");
    }

    if (body.work === true) {
      // Answer at once and keep working: the database doesn't wait for us.
      EdgeRuntime.waitUntil(
        work(admin as unknown as Admin, {
          "Content-Type": "application/json",
          apikey: req.headers.get("apikey") ?? "",
          "x-satellite-key": key,
        }).catch((e) => console.error("satellite round", e)),
      );
      return Response.json({ result: "working" }, { status: 202 });
    }

    const { farmId, run, part } = body;
    const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
    if (!isId(farmId)) return fail(400, "bad_request");

    if (body.finish === true) {
      const { data, error } = await admin.rpc("sat_finish", { p_farm: farmId });
      if (error) return fail(500, "server_error");
      return Response.json({ weeks: data });
    }

    let week: string;
    let pictureDate = "";
    if (run !== undefined) {
      // A later step of a week that was started before.
      if (!isId(run) || (body.store !== true && !(Number.isInteger(part) && PARTS[part as number]))) return fail(400, "bad_request");
      const { data: started } = await admin
        .from("weekly_runs").select("week_start, picture_date").eq("id", run).eq("farm_id", farmId).eq("is_published", false).maybeSingle();
      if (!started) return fail(404, "not_found");
      week = started.week_start;
      pictureDate = started.picture_date;
    } else {
      if (typeof body.week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.week) || new Date(`${body.week}T00:00:00Z`).getUTCDay() !== 1) {
        return fail(400, "bad_request");
      }
      week = body.week;
    }

    try {
      const [{ data: farm, error }, { data: middles }] = await Promise.all([
        admin.rpc("sat_squares", { p_farm: farmId }) as unknown as Promise<{ data: Farm; error: unknown }>,
        admin.from("parcel_shapes").select("centre_lat, centre_lng").eq("farm_id", farmId),
      ]);
      if (error) throw error;
      if (!farm?.squares?.length || !farm.parcels || !middles?.length) return fail(404, "not_found");
      if (!farm.epsg) return fail(422, "two_zones"); // the farm lies on the line between two map zones
      const { squares, parcels } = farm;

      if (body.store === true) {
        // Whole parcels, a few thousand squares at a time.
        const sizes = new Array<number>(parcels.length).fill(0);
        for (const [n] of squares) sizes[n]++;
        let group: string[] = [];
        let size = 0;
        for (let n = 0; n <= parcels.length; n++) {
          if (group.length > 0 && (n === parcels.length || size + sizes[n] > SQUARES_PER_CALL)) {
            const { error: storeError } = await admin.rpc("sat_store", { p_run: run, p_parcels: group });
            if (storeError) throw storeError;
            group = [];
            size = 0;
          }
          if (n < parcels.length) {
            group.push(parcels[n]);
            size += sizes[n];
          }
        }
        return Response.json({ result: "stored" });
      }

      const lats = middles.map((m) => m.centre_lat as number);
      const lngs = middles.map((m) => m.centre_lng as number);
      const area: Box = [
        Math.floor(Math.min(...lngs) * 10) / 10,
        Math.floor(Math.min(...lats) * 10) / 10,
        Math.ceil(Math.max(...lngs) * 10) / 10,
        Math.ceil(Math.max(...lats) * 10) / 10,
      ];
      const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [, x, y] of squares) {
        box[0] = Math.min(box[0], x - 5);
        box[1] = Math.min(box[1], y - 5);
        box[2] = Math.max(box[2], x + 5);
        box[3] = Math.max(box[3], y + 5);
      }

      const days = await retry(() => findScenes(area, week, farm.epsg!));
      if (days.length === 0) return Response.json({ result: "none" });

      if (run !== undefined) {
        const scenes = days.find(([day]) => day === pictureDate)?.[1];
        if (!scenes) return fail(404, "not_found");
        await Promise.all(
          PARTS[part as number].map(async (band) => {
            const light = await retry(() => readBand(scenes, band, squares, box));
            const { error: bandError } = await admin.rpc("sat_band", { p_run: run, p_band: band, p_light: [...light] });
            if (bandError) throw bandError;
          }),
        );
        return Response.json({ result: "read" });
      }

      // The clearest day of the week (the newest, if several are as clear).
      let best: { day: string; ground: Uint16Array; clear: number } | null = null;
      for (const [day, scenes] of days) {
        const ground = await retry(() => readBand(scenes, "scl", squares, box));
        const clear = ground.reduce((n, v) => n + (CLEAR.has(v) ? 1 : 0), 0) / squares.length;
        if (!best || clear > best.clear + 0.02) best = { day, ground, clear };
        if (clear > 0.97) break; // clear enough: no need to open the older pictures
      }
      if (!best || best.clear < MIN_CLEAR) return Response.json({ result: "cloudy" });

      const { data: started, error: startError } = await admin.rpc("sat_start", {
        p_farm: farmId,
        p_picture: best.day,
        p_ground: [...best.ground],
      });
      if (startError) throw startError;
      if (!started) return Response.json({ result: "have", pictureDate: best.day });
      return Response.json({ result: "reading", run: started, parts: PARTS.length, pictureDate: best.day, clear: Math.round(best.clear * 100) });
    } catch (e) {
      console.error("satellite", farmId, week, e);
      return fail(502, "satellite_failed");
    }
  }),
};
