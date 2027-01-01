// One thing on the whole page: what happened, and what the person can do. Nothing else is behind it.
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { space } from "@/constants/theme";
import { AppText } from "./AppText";
import type { IconName } from "./Icon";
import { Lead, type Tone } from "./List";
import { useColors } from "@/lib/settings";

export function FullPage({ icon, tone, title, body, children }: { icon: IconName; tone?: Tone; title: string; body: string; children?: ReactNode }) {
  const colors = useColors();
  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={{ flexGrow: 1, justifyContent: "center", width: "100%", maxWidth: 480, alignSelf: "center", padding: space.xl, gap: space.lg }}>
      <Lead icon={icon} tone={tone} size={76} />
      <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
        {title}
      </AppText>
      <AppText variant="body" color={colors.textSecondary}>
        {body}
      </AppText>
      <View style={{ gap: space.sm }}>{children}</View>
    </ScrollView>
  );
}
