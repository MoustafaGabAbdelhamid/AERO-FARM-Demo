// The condition labels. A condition is always shown as colour + icon + word, never colour alone.
//   The WORD is the model's state: Healthy, Not Healthy, Seasonal Transition (or no picture).
//   The COLOUR also uses the score (0-100), so two shades exist for each word:
//     Healthy      green  (score 60 or more)   yellow (below 60)
//     Not Healthy  orange (score 30 or more)   dark red (below 30)
//   Forecasts have no score: green or orange.
// The words live in the translation files (src/lib/i18n), under "state".
import type { IconName } from "@/components/Icon";

// Status colours from canvas's 14 Dec check (colour-blind neighbours: deuteranopia dE >= 24.5).
export type Status = "healthy" | "watch" | "stressed" | "critical" | "noData" | "transition";

export type StatusStyle = {
  solid: string; // map squares
  tint: string; // chip background
  text: string; // chip text (7:1 contrast or better on the tint)
  border: string; // chip border
  dashed: boolean;
  icon: IconName;
};

export const STATUS: Record<Status, StatusStyle> = {
  healthy: {
    solid: "#17824F",
    tint: "#E3F4EA",
    text: "#14513A",
    border: "#17824F",
    dashed: false,
    icon: "healthy",
  },
  watch: {
    solid: "#F7CB22",
    tint: "#FFF8DC",
    text: "#6B5200",
    border: "#C99A00",
    dashed: false,
    icon: "healthy",
  },
  stressed: {
    solid: "#E4731A",
    tint: "#FFF0E0",
    text: "#8A3A00",
    border: "#E4731A",
    dashed: false,
    icon: "stressed",
  },
  critical: {
    solid: "#9E1B1B",
    tint: "#FDECEC",
    text: "#8E1B1B",
    border: "#9E1B1B",
    dashed: false,
    icon: "critical",
  },
  // Satellites miss days (clouds). Missing data must never look like Healthy.
  noData: {
    solid: "#8A8F94",
    tint: "#EBECEA",
    text: "#3F4541",
    border: "#8A8F94",
    dashed: true,
    icon: "noData",
  },
  // Seasonal transition (between crops or seasons). Soil colour, so it never looks like Healthy or like a problem.
  transition: {
    solid: "#A08C68",
    tint: "#F1EBDF",
    text: "#4A3F2C",
    border: "#8C7A55",
    dashed: false,
    icon: "transition",
  },
};

// Chip backgrounds and words for dark mode; map colours and borders stay the same.
const LIGHT_CHIPS = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, { tint: v.tint, text: v.text }])) as Record<Status, { tint: string; text: string }>;
const DARK_CHIPS: Record<Status, { tint: string; text: string }> = {
  healthy: { tint: "#173226", text: "#8FE0B5" },
  watch: { tint: "#3A3214", text: "#F5D86A" },
  stressed: { tint: "#3D2614", text: "#FFB27A" },
  critical: { tint: "#3D1A1A", text: "#FF9C9C" },
  noData: { tint: "#2A3236", text: "#C4CCD0" },
  transition: { tint: "#332C20", text: "#D8C7A4" },
};

// An inspector's parcel that still needs a report: blue, so it never looks like a condition
// (green to red) or like missing satellite data (grey).
const NEEDS_REPORT_LIGHT = { solid: "#2F7FC1", tint: "#E1EEF9", text: "#174A73", border: "#2F7FC1" };
const NEEDS_REPORT_DARK = { solid: "#6FA8DC", tint: "#16303F", text: "#A9D3F2", border: "#6FA8DC" };
export const NEEDS_REPORT: StatusStyle = { ...NEEDS_REPORT_LIGHT, dashed: false, icon: "photo" };

// A report waiting for the admin's review: amber, with an eye.
export const IN_REVIEW: StatusStyle = { ...STATUS.watch, icon: "watch" };

export function applyStatusPalette(dark: boolean) {
  for (const k of Object.keys(STATUS) as Status[]) Object.assign(STATUS[k], dark ? DARK_CHIPS[k] : LIGHT_CHIPS[k]);
  Object.assign(IN_REVIEW, { tint: STATUS.watch.tint, text: STATUS.watch.text });
  Object.assign(NEEDS_REPORT, dark ? NEEDS_REPORT_DARK : NEEDS_REPORT_LIGHT);
}

/** A state's colours on paper: always the light ones. */
export const printColours = (s: Status) => LIGHT_CHIPS[s];

// Worst first: used to sort fields so problems come to the top.
export const SEVERITY: Record<Status, number> = {
  critical: 4,
  stressed: 3,
  watch: 2,
  noData: 1,
  healthy: 0,
  transition: -1,
};

export const needsAttention = (s: Status) => s === "critical" || s === "stressed";

/** The state in words (translation key under "state"). */
export type HealthState = "healthy" | "notHealthy" | "transition" | "noData";
export const stateOf = (s: Status): HealthState =>
  s === "watch" ? "healthy" : s === "stressed" || s === "critical" ? "notHealthy" : s;

// Colours only; Healthy or Not Healthy itself always comes from the model.
const LOW_HEALTHY = 60;
const VERY_LOW = 30;

/**
 * The model's state and score -> the colour to show. Farm owners get no score, only the level that the
 * backend makes from it with the same limits (2 = the second shade).
 */
export function statusOf(state: string | null | undefined, score?: number | null, level?: number): Status {
  if (state === "healthy") return level === 2 || (score != null && score < LOW_HEALTHY) ? "watch" : "healthy";
  if (state === "not_healthy") return level === 2 || (score != null && score < VERY_LOW) ? "critical" : "stressed";
  return state === "transition" ? "transition" : "noData";
}
