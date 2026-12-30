import type { ReactNode } from "react";
import { View } from "react-native";

import { space } from "@/constants/theme";
import { useWide } from "@/lib/useWide";

/** Two parts beside each other on a computer, and under each other on a phone. */
export function Columns({ first, second, shares = [1, 1] }: { first: ReactNode; second: ReactNode; shares?: [number, number] }) {
  const wide = useWide();
  if (!wide)
    return (
      <>
        {first}
        {second}
      </>
    );
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.xl }}>
      <View style={{ flex: shares[0], minWidth: 0, gap: space.lg }}>{first}</View>
      <View style={{ flex: shares[1], minWidth: 0, gap: space.lg }}>{second}</View>
    </View>
  );
}
