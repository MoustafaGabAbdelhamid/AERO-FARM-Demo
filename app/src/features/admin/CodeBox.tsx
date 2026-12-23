// A secret shown ONCE (a username + starting password, or a sensor key), with how to hand it over.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { colors, fonts, radius, space } from "@/constants/theme";

type Line = { label?: string; value: string };

export function CodeBox({ title, lines, note, onDone }: { title: string; lines: Line[]; note: string; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ gap: space.md, padding: space.lg, borderRadius: radius.card, borderWidth: 2, borderColor: colors.brand, backgroundColor: colors.selectedTint }}
    >
      <AppText variant="section">{title}</AppText>
      {lines.map((line, i) => (
        <View key={i} style={{ gap: 2 }}>
          {line.label ? <AppText variant="secondary">{line.label}</AppText> : null}
          <AppText
            selectable
            style={{
              fontFamily: fonts.semibold,
              fontSize: line.value.length > 16 ? 17 : 26,
              letterSpacing: line.value.length > 16 ? 0 : 2,
              color: colors.text,
            }}
          >
            {line.value}
          </AppText>
        </View>
      ))}
      <AppText variant="secondary">{note}</AppText>
      <View style={{ flexDirection: "row" }}>
        <Button label={t("admin.codeDone")} icon="gotIt" kind="secondary" onPress={onDone} />
      </View>
    </View>
  );
}
