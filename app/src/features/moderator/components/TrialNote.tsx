// On every page with results: they come from the stand-in model, not from the final one.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";

import type { Field } from "@/features/fields/types";
import { useColors } from "@/lib/settings";

export function TrialNote({ parcels }: { parcels: Field[] }) {
  const colors = useColors();
  const { t } = useTranslation();
  if (!parcels.some((p) => p.isTrialModel)) return null;
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <Icon name="info" size={20} color={colors.textSecondary} />
      <AppText variant="caption" style={{ flex: 1 }}>
        {t("moderator.trial")}
      </AppText>
    </View>
  );
}
