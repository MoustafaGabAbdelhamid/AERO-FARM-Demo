// Repository: the ONLY place that knows where field data comes from.
// It reads from Supabase. Row-level security decides which parcels come back:
// a farm owner gets only his own parcels, a moderator the ones assigned to him, the admin all.
import { HA_PER_FEDDAN, type LatLng } from "@/lib/geo";
import { supabase } from "@/lib/supabase";
import { statusOf, type Status } from "@/constants/labels";
import { CAUSES, type Cause, type Crop, type Field, type FieldSquare, type Health, type Period, type WeekStatus } from "./types";

// Database horizon -> app period.
const PERIOD_OF: Record<string, Period> = { now: "today", week_1: "nextWeek", week_2: "inTwoWeeks" };

// Database crop name (English) -> translation key.
const CROP_OF: Record<string, Crop> = {
  wheat: "wheat",
  clover: "clover",
  maize: "maize",
  citrus: "citrus",
  potato: "potato",
  "sugar beet": "sugarBeet",
  onion: "onion",
  rice: "rice",
  cotton: "cotton",
  grass: "grass",
};
export const toCrop = (nameEn: string | null): Crop => (nameEn ? (CROP_OF[nameEn.toLowerCase()] ?? "none") : "none");

export const toCause = (c: string | null | undefined): Cause | undefined =>
  CAUSES.includes(c as Cause) ? (c as Cause) : undefined;

type Numbers = { score: number | null } & Record<Cause, number | null>;
const NUMBERS = "score, vegetation, chlorophyll, water, salinity";
const toHealth = (r: Numbers | undefined): Health | undefined =>
  r && r.score != null
    ? {
        score: r.score,
        vegetation: r.vegetation ?? 0,
        chlorophyll: r.chlorophyll ?? 0,
        water: r.water ?? 0,
        salinity: r.salinity ?? 0,
      }
    : undefined;

// GeoJSON [lng, lat] -> LatLng
const toLatLng = ([lng, lat]: number[]): LatLng => ({ latitude: lat, longitude: lng });

// The outer ring of the first polygon (our parcels are one piece each).
export function outerRing(geo: { type: string; coordinates: any }): LatLng[] {
  const ring: number[][] = geo.type === "MultiPolygon" ? geo.coordinates[0][0] : geo.coordinates[0];
  return ring.slice(0, -1).map(toLatLng); // GeoJSON repeats the first point at the end
}

type ShapeRow = {
  id: string;
  farm_id: string;
  name: string;
  crop_en: string | null;
  area_feddan: number | null;
  boundary: { type: string; coordinates: any };
};
// One parcel and period from its newest published week (view parcel_latest_status).
type StatusRow = Numbers & {
  parcel_id: string;
  horizon: string;
  status: string;
  main_cause: string | null;
  picture_date: string | null;
  week_start: string;
  source: string;
};

async function load(onlyId?: string): Promise<Field[]> {
  let shapesQuery = supabase.from("parcel_shapes").select("id, farm_id, name, crop_en, area_feddan, boundary");
  if (onlyId) shapesQuery = shapesQuery.eq("id", onlyId);
  let statusQuery = supabase
    .from("parcel_latest_status")
    .select(`parcel_id, horizon, status, main_cause, picture_date, week_start, source, ${NUMBERS}`);
  if (onlyId) statusQuery = statusQuery.eq("parcel_id", onlyId);
  const [{ data: shapes, error: shapesError }, { data: statuses, error: statusError }, { data: farms, error: farmsError }] =
    await Promise.all([shapesQuery, statusQuery, supabase.from("farms").select("id, name")]);
  if (shapesError) throw shapesError;
  if (statusError) throw statusError;
  if (farmsError) throw farmsError;
  const farmName = new Map((farms ?? []).map((f) => [f.id as string, f.name as string]));
  if (!shapes || shapes.length === 0) return [];

  const byParcel = new Map<string, StatusRow[]>();
  for (const r of (statuses ?? []) as StatusRow[]) byParcel.set(r.parcel_id, [...(byParcel.get(r.parcel_id) ?? []), r]);

  return (shapes as ShapeRow[]).map((p) => {
    const mine = byParcel.get(p.id) ?? [];
    const status: Record<Period, Status> = { today: "noData", nextWeek: "noData", inTwoWeeks: "noData" };
    const problems: Field["problems"] = { today: undefined, nextWeek: undefined, inTwoWeeks: undefined };
    for (const s of mine) {
      const period = PERIOD_OF[s.horizon];
      if (!period) continue;
      status[period] = statusOf(s.status, s.score);
      problems[period] = toCause(s.main_cause);
    }
    const now = mine.find((s) => s.horizon === "now");
    return {
      id: p.id,
      farmId: p.farm_id,
      farmName: farmName.get(p.farm_id) ?? "",
      name: p.name,
      crop: toCrop(p.crop_en),
      cropName: p.crop_en ?? undefined,
      areaHa: (p.area_feddan ?? 0) * HA_PER_FEDDAN, // rounded only when shown
      boundary: outerRing(p.boundary),
      status,
      problems,
      health: toHealth(now),
      updatedAt: now?.picture_date ?? now?.week_start ?? "",
      isTrialModel: !!now && now.source !== "model",
    };
  });
}

type PixelRow = Numbers & {
  now: string;
  week_1: string | null;
  week_2: string | null;
  cause: string | null;
  cause_week_1: string | null;
  cause_week_2: string | null;
  pixel_x: number;
  pixel_y: number;
  centre_lat: number;
  centre_lng: number;
  square: { type: string; coordinates: number[][][] };
};

export const fieldsRepo = {
  async list(): Promise<Field[]> {
    return load();
  },

  async get(id: string): Promise<Field | null> {
    const [field] = await load(id);
    return field ?? null;
  },

  /** The field's 10 m squares, for the newest published week, or for one past week (runId). */
  async squares(id: string, runId?: string): Promise<FieldSquare[]> {
    const { data, error } = await supabase.rpc("parcel_pixel_map", runId ? { p_parcel: id, p_run: runId } : { p_parcel: id });
    if (error) throw error;
    return ((data ?? []) as PixelRow[]).map((r) => {
      const status = statusOf(r.now, r.score);
      return {
        key: `${r.pixel_x}:${r.pixel_y}`,
        x: r.pixel_x,
        y: r.pixel_y,
        center: { latitude: r.centre_lat, longitude: r.centre_lng },
        corners: r.square.coordinates[0].slice(0, -1).map(toLatLng),
        status,
        byPeriod: { today: status, nextWeek: statusOf(r.week_1), inTwoWeeks: statusOf(r.week_2) },
        causes: { today: toCause(r.cause), nextWeek: toCause(r.cause_week_1), inTwoWeeks: toCause(r.cause_week_2) },
        health: toHealth(r),
      };
    });
  },

  /** The parcel's condition (today's view) for every published week, oldest first. */
  async history(id: string): Promise<WeekStatus[]> {
    const [{ data: runs, error: runsError }, { data: rows, error: rowsError }] = await Promise.all([
      supabase.from("weekly_runs").select("id, week_start, picture_date").eq("is_published", true),
      supabase.from("parcel_status").select("run_id, status, main_cause, score").eq("parcel_id", id).eq("horizon", "now"),
    ]);
    if (runsError) throw runsError;
    if (rowsError) throw rowsError;
    const byRun = new Map((rows ?? []).map((r) => [r.run_id as string, r as { status: string; main_cause: string | null; score: number | null }]));
    // One entry per week (a parcel has at most one run per week).
    const byWeek = new Map<string, WeekStatus>();
    for (const r of runs ?? []) {
      if (!byRun.has(r.id)) continue;
      const row = byRun.get(r.id)!;
      byWeek.set(r.week_start, {
        runId: r.id,
        weekStart: r.week_start,
        pictureDate: r.picture_date,
        status: statusOf(row.status, row.score),
        problem: toCause(row.main_cause),
        score: row.score ?? undefined,
      });
    }
    return [...byWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  },
};
