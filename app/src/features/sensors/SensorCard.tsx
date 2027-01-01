// What the field's sensor box says, in farming words, not numbers from a machine.
//
//   * OwnerSensorTips (farm owner): only the problems, as a thing to do ("The soil is dry: water
//     today"). Nothing shows when all is fine or the box is quiet.
//   * SensorDetails (moderator, parcel screen): each measure as a word plus its value
//     ("Soil water: Dry · 18%"), and how long ago it was measured.
//
// The limits are rough values for grass and field crops, to be checked by an agronomist
// and the IoT team before real use. They live in one place (LIMITS) so they are easy to change.
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Card } from "@/components/List";
import { Icon, type IconName } from "@/components/Icon";
import { type Status } from "@/constants/labels";
import { space } from "@/constants/theme";
import { minutesSince, SENSOR_QUIET_MINUTES, useParcelSensors, type Reading } from "./sensorsRepo";
import { useColors, useLooks } from "@/lib/settings";

export const LIMITS = {
  soilDry: 15, // soil moisture % below this: dry
  soilWet: 35, // above this: very wet
  hot: 35, // air °C above this: very hot
  cold: 5, // below this: cold
  humid: 85, // air humidity % above this: disease risk
};

type Level = { word: string; status: Status; tip?: string };
type Measure = "soil" | "heat" | "humidity";

function soilLevel(v: number): Level {
  if (v < LIMITS.soilDry) return { word: "dry", status: "stressed", tip: "soilDry" };
  if (v > LIMITS.soilWet) return { word: "wet", status: "watch", tip: "soilWet" };
  return { word: "good", status: "healthy" };
}
function heatLevel(v: number): Level {
  if (v > LIMITS.hot) return { word: "hot", status: "stressed", tip: "hot" };
  if (v < LIMITS.cold) return { word: "cold", status: "watch", tip: "cold" };
  return { word: "normal", status: "healthy" };
}
function humidityLevel(v: number): Level {
  if (v > LIMITS.humid) return { word: "humid", status: "watch", tip: "humid" };
  return { word: "normal", status: "healthy" };
}

/** The newest reading from the parcel's working boxes, or null. */
function useNewestReading(parcelId: string): Reading | null {
  const { data: sensors } = useParcelSensors(parcelId);
  const readings = (sensors ?? [])
    .filter((s) => s.isActive && s.latest)
    .map((s) => s.latest as Reading)
    .sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt));
  return readings[0] ?? null;
}

function levels(r: Reading): { measure: Measure; level: Level; value: string; icon: IconName }[] {
  const out: { measure: Measure; level: Level; value: string; icon: IconName }[] = [];
  if (r.soilMoisturePct != null) out.push({ measure: "soil", level: soilLevel(r.soilMoisturePct), value: `${Math.round(r.soilMoisturePct)}%`, icon: "moisture" });
  if (r.airTempC != null) out.push({ measure: "heat", level: heatLevel(r.airTempC), value: `${Math.round(r.airTempC)}°C`, icon: "temperature" });
  if (r.airHumidityPct != null) out.push({ measure: "humidity", level: humidityLevel(r.airHumidityPct), value: `${Math.round(r.airHumidityPct)}%`, icon: "weather" });
  return out;
}

/** Farm owner: only what needs doing, from a fresh reading. */
export function OwnerSensorTips({ parcelId }: { parcelId: string }) {
  const { STATUS: chips } = useLooks();
  const { t } = useTranslation();
  const r = useNewestReading(parcelId);
  if (!r || minutesSince(r.measuredAt) > SENSOR_QUIET_MINUTES * 4) return null; // old readings could mislead
  const problems = levels(r).filter((l) => l.level.tip);
  if (problems.length === 0) return null;
  return (
    <Card>
      <AppText variant="section" accessibilityRole="header">
        {t("sensors.ownerTitle")}
      </AppText>
      {problems.map((p) => {
        const s = chips[p.level.status];
        return (
          <View key={p.measure} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <Icon name={p.icon} size={26} color={s.text} />
            <AppText variant="body" style={{ flex: 1 }}>
              {t(`sensors.tip.${p.level.tip}`)}
            </AppText>
          </View>
        );
      })}
    </Card>
  );
}

/** Moderator: each measure as a word and its value. */
export function SensorDetails({ parcelId }: { parcelId: string }) {
  const { STATUS: chips } = useLooks();
  const colors = useColors();
  const { t } = useTranslation();
  const { data: sensors } = useParcelSensors(parcelId);
  const active = (sensors ?? []).filter((s) => s.isActive);
  const r = useNewestReading(parcelId);
  if (active.length === 0) return null;
  const mins = r ? minutesSince(r.measuredAt) : null;
  const quiet = mins == null || mins > SENSOR_QUIET_MINUTES;
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <Icon name="sensor" size={24} color={colors.brand} />
        <AppText variant="section" accessibilityRole="header">
          {t("sensors.title")}
        </AppText>
      </View>
      {r
        ? levels(r).map((l) => {
            const s = chips[l.level.status];
            return (
              <View key={l.measure} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Icon name={l.icon} size={22} color={s.text} />
                <AppText variant="body" style={{ flex: 1 }}>
                  {t(`sensors.measure.${l.measure}`)}
                </AppText>
                <AppText variant="bodyStrong" color={s.text}>
                  {t(`sensors.word.${l.level.word}`)} · {l.value}
                </AppText>
              </View>
            );
          })
        : null}
      <AppText variant="caption" color={quiet ? colors.warningText : colors.textSecondary}>
        {mins == null ? t("sensors.never") : quiet ? t("sensors.quiet", { time: ago(t, mins) }) : t("sensors.measured", { time: ago(t, mins) })}
      </AppText>
    </Card>
  );
}

function ago(t: TFunction, mins: number) {
  if (mins < 1) return t("sensors.justNow");
  if (mins < 60) return t("sensors.minutesAgo", { count: mins });
  if (mins < 48 * 60) return t("sensors.hoursAgo", { count: Math.round(mins / 60) });
  return t("sensors.daysAgo", { count: Math.round(mins / 1440) });
}
