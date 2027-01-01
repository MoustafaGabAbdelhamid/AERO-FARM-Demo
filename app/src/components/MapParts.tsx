// What lies on and under every map: round-cornered buttons, a short note, and the panel below.
import BottomSheet, { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { useState, type ReactNode, type Ref } from "react";
import { ScrollView, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, mapStyle, radius, space } from "@/constants/theme";
import { useWide } from "@/lib/useWide";
import { AppText } from "./AppText";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { useColors } from "@/lib/settings";

/** A button in a corner of the map. */
export function MapButton({ icon, label, onPress, side = "start" }: { icon: IconName; label: string; onPress: () => void; side?: "start" | "end" }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        position: "absolute",
        top: insets.top + space.md,
        ...(side === "start" ? { start: space.md } : { end: space.md }),
        borderRadius: radius.card,
        backgroundColor: colors.card,
        boxShadow: `0 2px 8px ${colors.shadow}`,
      }}
    >
      <IconButton icon={icon} label={label} onPress={onPress} />
    </View>
  );
}

const CREDIT_LINE = 18; // the height that the credits take at the bottom of a map

/** A few words on the map: "Tap a square to see it". `bottom` and `end` keep it off the panel; it sits above the map's credits. */
export function MapNote({ icon, text, bottom, end = 0 }: { icon: IconName; text: string; bottom: number; end?: number }) {
  return (
    <View style={{ position: "absolute", start: space.lg, end: space.lg + end, bottom: bottom + CREDIT_LINE + space.sm, alignItems: "center", pointerEvents: "none" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 10, backgroundColor: mapStyle.tag }}>
        <Icon name={icon} size={20} color={mapStyle.tagText} />
        <AppText variant="caption" color={mapStyle.tagText} style={{ fontFamily: fonts.semibold }}>
          {text}
        </AppText>
      </View>
    </View>
  );
}

/** How much of the page the panel covers: only its top, half of the page, or nearly all of it. */
export const PANEL_HALF = 0.52;
const SIDE_PANEL = 420; // on a computer the panel is beside the map
/** How much the panel covers, measured on the page itself: the window's height leaves out the phone's bars. */
export function usePanelInset() {
  const window = useWindowDimensions().height;
  const [page, setPage] = useState(window);
  const wide = useWide();
  return { onLayout: (e: LayoutChangeEvent) => setPage(e.nativeEvent.layout.height), inset: wide ? 0 : page * PANEL_HALF, endInset: wide ? SIDE_PANEL : 0 };
}
const HEIGHTS = ["24%", `${PANEL_HALF * 100}%`, "92%"];

/** The panel under a map: it can be pulled up and down. On a computer it stands beside the map. */
export function MapPanel({ children, ref, onChange }: { children: ReactNode; ref?: Ref<BottomSheet>; onChange?: (index: number) => void }) {
  const colors = useColors();
  const wide = useWide();
  if (wide)
    return (
      <ScrollView
        style={{ position: "absolute", top: 0, bottom: 0, end: 0, width: SIDE_PANEL, backgroundColor: colors.page, borderStartWidth: 1, borderColor: colors.border }}
        contentContainerStyle={{ padding: space.xl, gap: space.lg }}
      >
        {children}
      </ScrollView>
    );
  return (
    <BottomSheet
      ref={ref}
      index={1}
      snapPoints={HEIGHTS}
      enableDynamicSizing={false}
      onChange={onChange}
      handleIndicatorStyle={{ backgroundColor: colors.fieldBorder, width: 44, height: 5 }}
      handleStyle={{ paddingVertical: 10 }}
      backgroundStyle={{ backgroundColor: colors.page, borderRadius: 20 }}
    >
      <BottomSheetScrollView contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.lg, paddingBottom: space.xxl }}>{children}</BottomSheetScrollView>
    </BottomSheet>
  );
}
