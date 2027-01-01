// The score and the four measures as bars, 0 to 100 (higher is better). Moderators only.
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { AppText } from "@/components/AppText";
import { Icon, type IconName } from "@/components/Icon";
import { Card } from "@/components/List";
import { STATUS, type Status } from "@/constants/labels";
import { space } from "@/constants/theme";
import type { Health } from "@/features/fields/types";
import { useColors } from "@/lib/settings";

const ROWS: [keyof Health, IconName][] = [
  ["score", "score"],
  ["vegetation", "vegetation"],
  ["chlorophyll", "chlorophyll"],
  ["water", "water"],
  ["salinity", "salinity"],
];

/** status: the score's bar has the colour of the state it leads to. */
export function MeasureBars({ health, status }: { health: Health; status: Status }) {
  const colors = useColors();
  const { t } = useTranslation();
  const still = useReducedMotion();
  return (
    <Card>
      {ROWS.map(([key, icon]) => {
        const value = Math.round(health[key]);
        const main = key === "score";
        return (
          <View key={key} accessible accessibilityLabel={`${t(`measure.${key}`)}: ${value}`} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <Icon name={icon} size={20} color={colors.textSecondary} />
              <AppText variant={main ? "bodyStrong" : "secondary"} style={{ flex: 1 }}>
                {t(`measure.${key}`)}
              </AppText>
              <AppText variant="bodyStrong">{String(value)}</AppText>
            </View>
            <View style={{ flexDirection: "row", height: main ? 8 : 6, borderRadius: 4, overflow: "hidden", backgroundColor: colors.sunk }}>
              <Animated.View
                style={{ width: `${value}%`, borderRadius: 4, backgroundColor: main ? STATUS[status].solid : colors.brand, transitionProperty: "width", transitionDuration: still ? 0 : 300 }}
              />
            </View>
          </View>
        );
      })}
    </Card>
  );
}
