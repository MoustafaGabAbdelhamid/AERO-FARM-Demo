// The page's main buttons, always in reach at the bottom.
import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, space } from "@/constants/theme";

export function BottomBar({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ padding: space.lg, paddingBottom: Math.max(space.lg, insets.bottom), borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card }}>
      <View style={{ width: "100%", maxWidth: 720, alignSelf: "center", flexDirection: "row", gap: space.sm }}>{children}</View>
    </View>
  );
}
