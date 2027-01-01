// A card on a computer's page: a heading, a tool at its end, and what it shows.
import type { ReactNode } from "react";
import { View } from "react-native";

import { radius, space } from "@/constants/theme";
import { useColors } from "@/lib/settings";
import { AppText } from "./AppText";

export function Panel({ title, end, flex, children }: { title: string; end?: ReactNode; flex?: number; children: ReactNode }) {
  const colors = useColors();
  return (
    <View role="region" aria-label={title} style={{ flex, minWidth: 0, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, minHeight: 58, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <AppText variant="section" accessibilityRole="header" style={{ flexGrow: 1, flexShrink: 1 }}>
          {title}
        </AppText>
        {end}
      </View>
      {children}
    </View>
  );
}
