// The score week by week as a line. Weeks without a clear picture leave a gap. In Arabic the time runs
// from right to left, like the text.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";

import { AppText } from "@/components/AppText";
import { Card } from "@/components/List";
import { STATUS } from "@/constants/labels";
import { fonts } from "@/constants/theme";
import type { WeekStatus } from "@/features/fields/types";
import { shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useSettings, useColors } from "@/lib/settings";
import { dayOf } from "../scoreTrend";

const HEIGHT = 130;
const SIDE = 18;
const TOP = 26;

export function ScoreLine({ weeks }: { weeks: WeekStatus[] }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const { rtl } = useSettings();
  const [width, setWidth] = useState(0);
  const first = Date.parse(dayOf(weeks[0]));
  const span = Math.max(Date.parse(dayOf(weeks[weeks.length - 1])) - first, 1);
  const x = (w: WeekStatus) => {
    const along = SIDE + ((Date.parse(dayOf(w)) - first) / span) * (width - 2 * SIDE);
    return rtl ? width - along : along;
  };
  const y = (score: number) => TOP + (1 - score / 100) * (HEIGHT - TOP - 10);

  let line = "";
  let broken = true;
  for (const w of weeks) {
    if (w.score === undefined) broken = true;
    else {
      line += `${broken ? "M" : "L"}${x(w).toFixed(1)} ${y(w.score).toFixed(1)}`;
      broken = false;
    }
  }
  const scored = weeks.filter((w) => w.score !== undefined);
  const newest = scored[scored.length - 1];
  const highest = scored.reduce<WeekStatus | undefined>((best, w) => (!best || w.score! > best.score! ? w : best), undefined);
  if (!newest || !highest) return null;
  const date = (w: WeekStatus) => shortDate(dayOf(w), 0, i18n.language);

  return (
    <Card>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("moderator.chart", { from: date(weeks[0]), to: date(weeks[weeks.length - 1]), score: Math.round(newest.score!) })}
        style={{ height: HEIGHT }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {[0, 50, 100].map((v) => (
              <Line key={v} x1={0} x2={width} y1={y(v)} y2={y(v)} stroke={colors.border} strokeWidth={1} strokeDasharray={v === 50 ? "4 4" : undefined} />
            ))}
            <Path testID="score-line" d={line} fill="none" stroke={colors.brand} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {scored.map((w) => (
              <Circle key={w.weekStart} cx={x(w)} cy={y(w.score!)} r={w === newest ? 6 : 3} fill={w === newest ? STATUS[w.status].solid : colors.brand} />
            ))}
            {[...new Set([highest, newest])].map((w) => (
              <SvgText key={`n-${w.weekStart}`} x={x(w)} y={y(w.score!) - 11} textAnchor="middle" fontFamily={fonts.semibold} fontSize={14} fill={colors.text}>
                {shown(String(Math.round(w.score!)))}
              </SvgText>
            ))}
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <AppText variant="caption">{date(weeks[0])}</AppText>
        <AppText variant="caption">{date(weeks[weeks.length - 1])}</AppText>
      </View>
    </Card>
  );
}
