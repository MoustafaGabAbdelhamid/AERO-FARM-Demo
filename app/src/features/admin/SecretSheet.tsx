// A password or key that is shown only once, in a window of its own, with a Copy button for each line.
// A tap beside the window doesn't close it: the secret would be lost.
import { setStringAsync } from "expo-clipboard";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { Lead } from "@/components/List";
import { Sheet } from "@/components/Popup";
import { fonts, radius, space } from "@/constants/theme";
import { useColors } from "@/lib/settings";

export type SecretLine = { label: string; value: string };

export function SecretLines({ lines }: { lines: SecretLine[] }) {
  const colors = useColors();
  const { t } = useTranslation();
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <View style={{ gap: space.md }}>
      {lines.map((line) => (
        <View key={line.label} style={{ flexDirection: "row", alignItems: "center", gap: space.sm, paddingStart: space.lg, paddingEnd: space.sm, paddingVertical: space.sm, borderRadius: radius.card, backgroundColor: colors.sunk }}>
          <View style={{ flex: 1 }}>
            <AppText variant="caption" accessibilityLiveRegion="polite">
              {copied === line.label ? `${line.label} · ${t("admin.copied")}` : line.label}
            </AppText>
            {/* raw: a username, password or key is never changed, not even its digits. */}
            <AppText raw selectable style={{ fontFamily: fonts.semibold, fontSize: line.value.length > 20 ? 16 : 20 }}>
              {line.value}
            </AppText>
          </View>
          <IconButton
            icon={copied === line.label ? "gotIt" : "copy"}
            label={t("admin.copy", { what: line.label })}
            color={colors.brand}
            onPress={() => void setStringAsync(line.value).then(() => setCopied(line.label))}
          />
        </View>
      ))}
    </View>
  );
}

export function SecretSheet({ title, lines, note, onDone }: { title: string; lines: SecretLine[] | null; note: string; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <Sheet visible={!!lines} title={title} onClose={() => {}}>
      <Lead icon="key" tone="success" size={52} />
      <AppText variant="secondary">{note}</AppText>
      <SecretLines lines={lines ?? []} />
      <ButtonRow>
        <Button label={t("admin.codeDone")} onPress={onDone} />
      </ButtonRow>
    </Sheet>
  );
}
