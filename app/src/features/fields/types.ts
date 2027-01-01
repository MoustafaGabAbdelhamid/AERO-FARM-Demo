import type { Status } from "@/constants/labels";
import type { LatLng } from "@/lib/geo";

// The three time periods the models give a status for.
export const PERIODS = ["today", "nextWeek", "inTwoWeeks"] as const;
export type Period = (typeof PERIODS)[number];

// How many days after the satellite image each period is.
export const PERIOD_OFFSET_DAYS: Record<Period, number> = {
  today: 0,
  nextWeek: 7,
  inTwoWeeks: 14,
};

// Translation key under "crop" (see the i18n files). "none" = fallow, nothing planted.
export type Crop =
  | "wheat"
  | "clover"
  | "maize"
  | "citrus"
  | "potato"
  | "sugarBeet"
  | "onion"
  | "rice"
  | "cotton"
  | "grass"
  | "none";

// What the model measures, 0..100 each (higher is better), and the main reason of a problem: the
// lowest of them. (Salinity is measured, but the model never gives it as the reason so far.)
export const CAUSES = ["vegetation", "chlorophyll", "water", "salinity"] as const;
export type Cause = (typeof CAUSES)[number];

/** The numbers behind a condition, 0..100. score = 35% vegetation + 35% chlorophyll + 30% water. */
export type Health = Record<Cause, number> & { score: number };

export type Field = {
  id: string;
  farmId: string;
  farmName: string;
  name: string; // given by the admin or farm owner, never translated
  crop: Crop;
  cropName?: string; // the database's English name, shown if a crop has no translation yet
  areaHa: number;
  boundary: LatLng[]; // the parcel shape
  status: Record<Period, Status>;
  problems: Record<Period, Cause | undefined>; // main reason of the problem; absent when healthy or unknown
  health?: Health; // the numbers of the latest picture
  updatedAt: string; // date of the satellite image the status comes from (YYYY-MM-DD)
  worse?: boolean; // worse than on the clear picture before this one (moderators and the admin)
  clouds?: boolean; // a newer picture exists, but clouds covered the parcel: the state is the last clear one
  isTrialModel?: boolean; // a real picture, judged by the stand-in model (not the final one)
};

// One 10 m satellite square (pixel) of a field, cut to the field's edge, with its condition.
export type FieldSquare = {
  key: string;
  x: number; // its centre in metres (UTM), as the database names it
  y: number;
  center: LatLng;
  corners: LatLng[];
  status: Status; // today
  byPeriod: Record<Period, Status>; // today, next week, the week after (forecasts: moderators only)
  causes: Record<Period, Cause | undefined>; // the main reason in this square, when it is not healthy
  health?: Health;
};

/** A square drawn on top of the map in its own colour. */
// `ring`: only outlined, so that the colour under it stays readable.
export type MapMark = { key: string; corners: LatLng[]; color: string; ring?: boolean };

// One week in a parcel's history: the parcel's condition that week.
export type WeekStatus = {
  runId: string | null; // the published week; null = clouds covered the whole farm, there is nothing to open
  weekStart: string;
  pictureDate: string | null;
  status: Status;
  problem?: Cause; // the main reason that week, when there was a problem
  score?: number;
};
