// The main page of a role: a blue top with one clear sentence, and the content under it.
// The top scrolls away with the page; only a strip behind the phone's clock stays blue.
import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { Platform, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { space } from "@/constants/theme";
import { useSettings, useColors } from "@/lib/settings";
import { useWide } from "@/lib/useWide";
import { AppText } from "./AppText";
import { useOfflineLine } from "./OfflineLine";
import { FormScroll } from "./FormScroll";

type Props = {
  over?: string; // a few words above the sentence
  title: string;
  sub?: string;
  end?: ReactNode; // a button in the corner
  action?: ReactNode; // a button under the sentence
  wideActions?: ReactNode; // buttons beside the title, on a computer
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
};

export function RolePage({ over, title, sub, end, action, wideActions, children, refreshing = false, onRefresh }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const wide = useWide();
  const line = useOfflineLine();
  const { dark } = useSettings();
  if (wide)
    return (
      <FormScroll style={{ backgroundColor: colors.page }} contentContainerStyle={{ width: "100%", maxWidth: 1240, padding: space.xxl, gap: space.xl }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: space.lg }}>
          <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 260 }}>
            {over ? <AppText variant="secondary">{over}</AppText> : null}
            <AppText accessibilityRole="header" variant="title" style={{ fontSize: 30 }}>
              {title}
            </AppText>
            {sub ? <AppText variant="secondary">{sub}</AppText> : null}
          </View>
          {wideActions ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{wideActions}</View> : null}
        </View>
        {children}
      </FormScroll>
    );
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      {focused ? <StatusBar style={line && !dark ? "dark" : "light"} /> : null}
      <View style={{ height: insets.top, backgroundColor: colors.hero }} />
      <FormScroll
        contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
      >
        <View style={{ backgroundColor: colors.hero, overflow: "hidden", paddingHorizontal: 20, paddingTop: space.xl, paddingBottom: 22 }}>
          <Squares />
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: end ? 44 : 0 }}>
            <AppText variant="secondary" color={colors.heroTextSecondary} style={{ flex: 1 }}>
              {over ?? ""}
            </AppText>
            {end}
          </View>
          <AppText
            accessibilityRole="header"
            variant="title"
            color={colors.heroText}
            textBreakStrategy="balanced"
            style={[{ fontSize: 30, maxWidth: 330 }, Platform.OS === "web" ? ({ textWrap: "balance" } as object) : null]}
          >
            {title}
          </AppText>
          {sub ? (
            <AppText variant="secondary" color={colors.heroTextSecondary} style={{ marginTop: space.xs }}>
              {sub}
            </AppText>
          ) : null}
          {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
        </View>
        <View style={{ flexGrow: 1, padding: space.lg, gap: space.lg, paddingBottom: space.xxl }}>{children}</View>
      </FormScroll>
    </View>
  );
}

const SIZE = 22;
const COLUMNS = 8;
const ROWS = 12;

/** The squares of the satellite picture, fading in from the far side of the top. */
function Squares() {
  const colors = useColors();
  const { rtl } = useSettings();
  let path = "";
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLUMNS; x++) {
      const random = Math.abs(Math.sin((x + 3) * 12.98 + (y + 3) * 4.14) * 43758.54) % 1; // always the same picture
      if (random < (x / COLUMNS) * 0.95) path += `M${x * SIZE} ${y * SIZE}h${SIZE - 2}v${SIZE - 2}h-${SIZE - 2}z`;
    }
  return (
    <View style={{ position: "absolute", top: 0, end: 0, transform: [{ scaleX: rtl ? -1 : 1 }], pointerEvents: "none" }}>
      <Svg width={COLUMNS * SIZE} height={ROWS * SIZE}>
        <Path d={path} fill={colors.heroTile} />
      </Svg>
    </View>
  );
}
