// The last weeks as stacked bars: not healthy at the bottom, then healthy, then what the clouds or a
// changing season hide. Pointing at a bar, or pressing it, writes its numbers under the chart.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { space } from "@/constants/theme";
import { shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useColors, useLooks } from "@/lib/settings";

export type Week = { week: string; healthy: number; notHealthy: number; other: number };

const HEIGHT = 220;

export function WeeksChart({ weeks }: { weeks: Week[] }) {
  const { t, i18n } = useTranslation();
  const colors = useColors();
  const { STATUS } = useLooks();
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(...weeks.map((w) => w.healthy + w.notHealthy + w.other), 1);
  const date = (w: Week) => shortDate(w.week, 0, i18n.language);
  const series = [
    { key: "notHealthy", color: STATUS.stressed.solid },
    { key: "healthy", color: STATUS.healthy.solid },
    { key: "other", color: colors.border },
  ] as const;
  const named = (k: (typeof series)[number]["key"]) => (k === "other" ? t("moderator.dash.hidden") : t(`state.${k}`));
  const says = (w: Week) => t("moderator.dash.week", { date: date(w), bad: shown(String(w.notHealthy)), good: shown(String(w.healthy)), other: shown(String(w.other)) });
  const picked = weeks[at ?? weeks.length - 1];
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: space.xs }}>
        {series.map((s) => (
          <View key={s.key} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: s.color }} />
            <AppText variant="secondary">{named(s.key)}</AppText>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <View aria-hidden style={{ height: HEIGHT, justifyContent: "space-between" }}>
          <AppText variant="small">{shown(String(most))}</AppText>
          <AppText variant="small">{shown("0")}</AppText>
        </View>
        <View style={{ flex: 1, flexDirection: "row", height: HEIGHT, borderBottomWidth: 1, borderColor: colors.border }}>
          {weeks.map((w, i) => (
            <Pressable key={w.week} onPress={() => setAt(i)} onHoverIn={() => setAt(i)} onHoverOut={() => setAt(null)} accessibilityRole="button" accessibilityLabel={says(w)} style={{ flex: 1, height: HEIGHT, justifyContent: "flex-end", alignItems: "center", backgroundColor: at === i ? colors.pressed : "transparent" }}>
              <View style={{ width: "48%", maxWidth: 28, flexDirection: "column-reverse", gap: 2 }}>
                {series.map((s) => (w[s.key] ? <View key={s.key} style={{ height: Math.max((w[s.key] / most) * (HEIGHT - 8), 3), backgroundColor: s.color }} /> : null))}
              </View>
            </Pressable>
          ))}
        </View>
      </View>
      <View aria-hidden style={{ flexDirection: "row", justifyContent: "space-between", paddingStart: space.lg }}>
        <AppText variant="small">{date(weeks[0])}</AppText>
        {weeks.length > 4 ? <AppText variant="small">{date(weeks[Math.floor((weeks.length - 1) / 2)])}</AppText> : null}
        {weeks.length > 1 ? <AppText variant="small">{date(weeks[weeks.length - 1])}</AppText> : null}
      </View>
      <AppText variant="caption">
        {says(picked)}
      </AppText>
    </View>
  );
}
