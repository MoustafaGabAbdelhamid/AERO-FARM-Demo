// The key to the colours of the squares.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { STATUS, type Status } from "@/constants/labels";
import { space } from "@/constants/theme";
import { AppText } from "./AppText";

const SHADES: Status[] = ["healthy", "watch", "stressed", "critical"];

export function StateLegend() {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: space.xs }}>
      {SHADES.map((s) => (
        <View key={s} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View style={{ width: 16, height: 16, borderRadius: 3, backgroundColor: STATUS[s].solid }} />
          <AppText variant="caption">{t(`legend.${s}`)}</AppText>
        </View>
      ))}
    </View>
  );
}
