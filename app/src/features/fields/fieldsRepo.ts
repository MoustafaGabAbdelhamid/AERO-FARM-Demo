// The ONLY place that knows where field data comes from. The backend decides which parcels come back:
// a farm owner gets only their own parcels, a moderator the ones they follow, the admin all.
import { api } from "@/lib/api";
import { HA_PER_FEDDAN, type LatLng } from "@/lib/geo";
import { both } from "@/lib/names";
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
const toHealth = (r: Partial<Numbers> | undefined): Health | undefined =>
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

// Farm owners get only { when, state, level, cause, picture, source }.
type StateRow = Partial<Numbers> & { worse?: boolean; when: string; state: string; level?: number; cause: string | null; picture: string; source: string };
type ParcelAnswer = {
  id: string;
  farmId: string;
  farmName: string;
  farmNameEn: string | null;
  name: string;
  nameEn: string | null;
  crop: string | null;
  areaFeddan: number | null;
  boundary: { type: string; coordinates: any };
  states: StateRow[]; // from the newest clear picture
  clouds: boolean;
};

function toField(p: ParcelAnswer): Field {
  const status: Record<Period, Status> = { today: "noData", nextWeek: "noData", inTwoWeeks: "noData" };
  const problems: Field["problems"] = { today: undefined, nextWeek: undefined, inTwoWeeks: undefined };
  for (const s of p.states) {
    const period = PERIOD_OF[s.when];
    if (!period) continue;
    status[period] = statusOf(s.state, s.score, s.level);
    problems[period] = toCause(s.cause);
  }
  const now = p.states.find((s) => s.when === "now");
  return {
    id: p.id,
    farmId: p.farmId,
    farmName: both(p.farmName, p.farmNameEn),
    name: both(p.name, p.nameEn),
    crop: toCrop(p.crop),
    cropName: p.crop ?? undefined,
    worse: now?.worse,
    areaHa: (p.areaFeddan ?? 0) * HA_PER_FEDDAN, // rounded only when shown
    boundary: outerRing(p.boundary),
    status,
    problems,
    health: toHealth(now),
    updatedAt: now?.picture ?? "",
    clouds: p.clouds,
    isTrialModel: !!now && now.source !== "model",
  };
}

export type SquareAnswer = Partial<Numbers> & {
  x: number;
  y: number;
  lat: number;
  lng: number;
  square: { type: string; coordinates: number[][][] };
  now: string;
  level?: number;
  week1?: string | null;
  week2?: string | null;
  cause: string | null;
  causeWeek1?: string | null;
  causeWeek2?: string | null;
};
export function toSquare(r: SquareAnswer): FieldSquare {
  const status = statusOf(r.now, r.score, r.level);
  return {
    key: `${r.x}:${r.y}`,
    x: r.x,
    y: r.y,
    center: { latitude: r.lat, longitude: r.lng },
    corners: r.square.coordinates[0].slice(0, -1).map(toLatLng),
    status,
    byPeriod: { today: status, nextWeek: statusOf(r.week1), inTwoWeeks: statusOf(r.week2) },
    causes: { today: toCause(r.cause), nextWeek: toCause(r.causeWeek1), inTwoWeeks: toCause(r.causeWeek2) },
    health: toHealth(r),
  };
}
type WeekAnswer = { run: string | null; week: string; picture: string | null; state: string; cause: string | null; score: number | null };

export const fieldsRepo = {
  /** A moderator's parcels week by week, and each parcel's clear picture before the current one. */
  trend: async () =>
    api.get<{ weeks: { week: string; healthy: number; notHealthy: number; other: number }[]; before: { parcel: string; score: number | null; picture: string }[] }>("/trend"),
  list: async (): Promise<Field[]> => (await api.get<{ parcels: ParcelAnswer[] }>("/parcels")).parcels.map(toField),

  async get(id: string): Promise<Field | null> {
    const { parcel } = await api.get<{ parcel: ParcelAnswer | null }>(`/parcels/${id}`);
    return parcel && toField(parcel);
  },

  /** All 10 m squares of the parcel, for the newest published week, or for one past week (runId). */
  async squares(id: string, runId?: string): Promise<FieldSquare[]> {
    const { squares } = await api.get<{ squares: SquareAnswer[] }>(`/parcels/${id}/squares${runId ? `?week=${runId}` : ""}`);
    return squares.map(toSquare);
  },

  /** The parcel's condition for every published week, oldest first. */
  async history(id: string): Promise<WeekStatus[]> {
    const { weeks } = await api.get<{ weeks: WeekAnswer[] }>(`/parcels/${id}/weeks`);
    return weeks.map((w) => ({
      runId: w.run,
      weekStart: w.week,
      pictureDate: w.picture,
      status: statusOf(w.state, w.score),
      problem: toCause(w.cause),
      score: w.score ?? undefined,
    }));
  },
};
