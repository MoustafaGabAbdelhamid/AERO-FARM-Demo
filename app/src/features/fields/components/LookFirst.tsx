// Warning for an old picture: shown ABOVE the advice, so the farm owner checks the field before acting.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";
import { radius, space } from "@/constants/theme";
import { daysSince } from "@/lib/dates";
import { useColors } from "@/lib/settings";

export function LookFirst({ updatedAt }: { updatedAt: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.sm,
        padding: space.md,
        borderRadius: radius.card,
        borderWidth: 1.5,
        borderColor: colors.warningText,
        backgroundColor: colors.warningTint,
      }}
    >
      <Icon name="oldData" size={24} color={colors.warningText} />
      <AppText variant="bodyStrong" color={colors.warningText} style={{ flex: 1 }}>
        {t("common.lookFirst", { count: daysSince(updatedAt) })}
      </AppText>
    </View>
  );
}
