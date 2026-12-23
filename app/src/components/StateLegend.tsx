// The key to the colours: each state's word with its shades (a lower score is the second shade).
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { STATUS, type HealthState, type Status } from "@/constants/labels";
import { space } from "@/constants/theme";
import { AppText } from "./AppText";

const SHADES: [HealthState, Status[]][] = [
  ["healthy", ["healthy", "watch"]],
  ["notHealthy", ["stressed", "critical"]],
  ["transition", ["transition"]],
];

export function StateLegend() {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: space.xs }}>
        {SHADES.map(([state, shades]) => (
          <View key={state} style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            {shades.map((s) => (
              <View key={s} style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: STATUS[s].border, backgroundColor: STATUS[s].solid }} />
            ))}
            <AppText variant="caption">{t(`state.${state}`)}</AppText>
          </View>
        ))}
      </View>
      <AppText variant="caption">{t("legend.shades")}</AppText>
    </View>
  );
}
