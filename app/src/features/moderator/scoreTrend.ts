// What the score did lately, for one sentence above its line.
import type { WeekStatus } from "@/features/fields/types";

/** The day a week's result stands for: its picture, or the week's first day when there was none. */
export const dayOf = (w: WeekStatus) => w.pictureDate ?? w.weekStart;

export type Trend = { kind: "fell" | "rose"; from: number; to: number; weeks: number } | { kind: "steady"; to: number };

const CHANGE = 5; // points in all; less than this is no news
const STEP = 1; // points from one picture to the next; less than this is a flat line, where a fall or a rise began

/** Goes back from the newest score as long as the line keeps its direction. weeks: oldest first. */
export function trendOf(weeks: WeekStatus[]): Trend | null {
  const scored = weeks.filter((w) => w.score !== undefined);
  const newest = scored.at(-1);
  if (!newest) return null;
  let best = { fell: newest, rose: newest };
  let going = { fell: true, rose: true };
  for (const w of scored.slice(0, -1).reverse()) {
    if (going.fell && w.score! >= best.fell.score! + STEP) best = { ...best, fell: w };
    else going = { ...going, fell: false };
    if (going.rose && w.score! <= best.rose.score! - STEP) best = { ...best, rose: w };
    else going = { ...going, rose: false };
  }
  const to = Math.round(newest.score!);
  for (const kind of ["fell", "rose"] as const) {
    const from = Math.round(best[kind].score!);
    if (Math.abs(from - to) >= CHANGE)
      return { kind, from, to, weeks: Math.max(1, Math.round((Date.parse(dayOf(newest)) - Date.parse(dayOf(best[kind]))) / (7 * 24 * 60 * 60 * 1000))) };
  }
  return { kind: "steady", to };
}
