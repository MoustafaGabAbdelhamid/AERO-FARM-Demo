// The day of the satellite picture a state comes from, and how long ago that was.
import { useTranslation } from "react-i18next";

import { AppText } from "@/components/AppText";
import { daysSince, shortDate } from "@/lib/dates";

export function PictureDate({ day }: { day: string }) {
  const { t, i18n } = useTranslation();
  if (!day) return null; // no picture yet: the state says so
  return <AppText variant="caption">{t("owner.pictureOf", { count: daysSince(day), date: shortDate(day, 0, i18n.language) })}</AppText>;
}
