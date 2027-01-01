// One step of a job: its number, what to do, and its content. A step that isn't possible yet looks
// locked and says why; a finished one has a tick.
import type { ReactNode } from "react";
import { View } from "react-native";

import { fonts, space } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon } from "./Icon";
import { useColors } from "@/lib/settings";

export function Step({ n, title, state, why, children }: { n: number; title: string; state: "now" | "done" | "locked"; why?: string; children?: ReactNode }) {
  const colors = useColors();
  const locked = state === "locked";
  const done = state === "done";
  return (
    <View style={{ flexDirection: "row", gap: space.md }} accessibilityState={{ disabled: locked }}>
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 9,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: done ? colors.successTint : locked ? colors.sunk : colors.brand,
        }}
      >
        {done ? (
          <Icon name="gotIt" size={18} color={colors.successText} />
        ) : (
          <AppText color={locked ? colors.textSecondary : colors.onBrand} style={{ fontFamily: fonts.semibold }}>
            {n}
          </AppText>
        )}
      </View>
      <View style={{ flex: 1, gap: 10 }}>
        <AppText variant="bodyStrong" accessibilityRole="header" color={locked ? colors.textSecondary : colors.text} style={{ marginTop: 3, fontSize: 18 }}>
          {title}
        </AppText>
        {locked ? why ? <AppText variant="caption">{why}</AppText> : null : children}
      </View>
    </View>
  );
}
