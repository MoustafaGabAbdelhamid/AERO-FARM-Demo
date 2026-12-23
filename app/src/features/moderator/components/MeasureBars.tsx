// The score and the four measures as bars, 0 to 100 (higher is better). Moderators only.
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { AppText } from "@/components/AppText";
import { Icon, type IconName } from "@/components/Icon";
import { colors, space } from "@/constants/theme";
import type { Health } from "@/features/fields/types";

const ROWS: [keyof Health, IconName][] = [
  ["score", "score"],
  ["vegetation", "vegetation"],
  ["chlorophyll", "chlorophyll"],
  ["water", "water"],
  ["salinity", "salinity"],
];

export function MeasureBars({ health }: { health: Health }) {
  const { t } = useTranslation();
  const still = useReducedMotion();
  return (
    <View style={{ gap: space.sm }}>
      {ROWS.map(([key, icon]) => {
        const value = Math.round(health[key]);
        const main = key === "score";
        return (
          <View key={key} accessible accessibilityLabel={`${t(`measure.${key}`)}: ${value}%`} style={{ gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
              <Icon name={icon} size={18} color={colors.brand} />
              <AppText variant={main ? "bodyStrong" : "secondary"} style={{ flex: 1 }}>
                {t(`measure.${key}`)}
              </AppText>
              <AppText variant="bodyStrong">{`${value}%`}</AppText>
            </View>
            <View style={{ flexDirection: "row", height: main ? 10 : 6, borderRadius: 5, overflow: "hidden", backgroundColor: colors.placeholder }}>
              <Animated.View
                style={{ width: `${value}%`, borderRadius: 5, backgroundColor: colors.brand, transitionProperty: "width", transitionDuration: still ? 0 : 300 }}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}
