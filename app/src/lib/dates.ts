import { staleAfterDays } from "@/constants/theme";

const DAY_MS = 24 * 60 * 60 * 1000;

const parseDay = (isoDay: string) => {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Whole days between an image date (YYYY-MM-DD) and today. */
export function daysSince(isoDay: string, now = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - parseDay(isoDay).getTime()) / DAY_MS));
}

export const isStale = (isoDay: string, now = new Date()) => daysSince(isoDay, now) > staleAfterDays;

/** "19 Dec" in English, "١٩ ديسمبر" in Arabic. */
export function shortDate(isoDay: string, addDays: number, locale: string): string {
  const d = parseDay(isoDay);
  d.setDate(d.getDate() + addDays);
  return d.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short" });
}

/** "28 December". */
export const longDate = (isoDay: string, locale: string) => parseDay(isoDay).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long" });

/** "30 Dec, 9:45": when something was done. */
export const dayAndTime = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** True if the image date plus addDays is before today (a forecast that has already passed). */
export function isPast(isoDay: string, addDays: number, now = new Date()): boolean {
  return daysSince(isoDay, now) > addDays;
}

/** "9:45". */
export const clock = (iso: string, locale: string) => new Date(iso).toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-GB", { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday" or "28 December". */
export function dayName(iso: string, locale: string, today: string, yesterday: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / DAY_MS);
  return days <= 0 ? today : days === 1 ? yesterday : d.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long" });
}
