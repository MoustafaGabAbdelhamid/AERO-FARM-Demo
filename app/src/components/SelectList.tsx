// Choose one thing from a list: a button that shows the current choice; tapping it opens the list.
// The list is as wide as its button and opens under it, or above it when there is no room below, and
// always stays on the screen (it scrolls if it is long). It looks the same in any place and size.
import { useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, radius, space, touch } from "@/constants/theme";
import { useSettings } from "@/lib/settings";
import { AppText } from "./AppText";
import { Icon, type IconName } from "./Icon";

// raw: show the words exactly as given (a language's own name).
export type SelectChoice<T extends string> = { value: T; label: string; icon?: IconName; raw?: boolean };

type Props<T extends string> = {
  label: string; // written above the button
  icon?: IconName; // used when the choice has no icon of its own
  value: T;
  choices: SelectChoice<T>[];
  onChange: (v: T) => void;
};

const ROW = touch.min + 4;
const GAP = space.xs; // between the button and the list
const CLOSE_MS = 200; // let the list finish closing before the screen is drawn again

type Place = { x: number; y: number; w: number; h: number; window: string };

export function SelectList<T extends string>({ label, icon, value, choices, onChange }: Props<T>) {
  const { t } = useTranslation();
  const { rtl } = useSettings();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const button = useRef<ComponentRef<typeof View>>(null);
  const [place, setPlace] = useState<Place | null>(null); // where the button is; null = the list is closed

  const size = `${screen.width}x${screen.height}`;
  const isOpen = place !== null && place.window === size; // turning the phone closes it
  const current = choices.find((c) => c.value === value);
  const currentIcon = current?.icon ?? icon;

  const open = () => button.current?.measureInWindow((x, y, w, h) => setPlace({ x, y, w, h, window: size }));
  const pick = (v: T) => {
    setPlace(null);
    if (v !== value) setTimeout(() => onChange(v), CLOSE_MS);
  };

  // Under the button if it fits there, otherwise on the side with more room.
  const full = choices.length * ROW + 2;
  const below = place ? screen.height - insets.bottom - space.sm - (place.y + place.h + GAP) : 0;
  const above = place ? place.y - GAP - insets.top - space.sm : 0;
  const up = below < full && above > below;
  const height = Math.min(full, Math.max(up ? above : below, ROW));

  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="bodyStrong">{label}</AppText>
      <View ref={button} collapsable={false}>
        <Pressable
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${current?.label ?? ""}`}
          accessibilityState={{ expanded: isOpen }}
          style={({ pressed }) => ({
            minHeight: ROW,
            flexDirection: "row",
            alignItems: "center",
            gap: space.sm,
            paddingHorizontal: space.md,
            borderRadius: radius.card,
            borderWidth: isOpen ? 2 : 1.5,
            borderColor: isOpen ? colors.brand : colors.fieldBorder,
            backgroundColor: pressed ? colors.pressed : colors.card,
          })}
        >
          {currentIcon ? <Icon name={currentIcon} size={22} color={colors.brand} /> : null}
          <AppText variant="bodyStrong" raw={current?.raw} numberOfLines={1} style={{ flex: 1 }}>
            {current?.label ?? ""}
          </AppText>
          <Icon name={isOpen ? "more" : "openList"} size={16} color={colors.textSecondary} weight="bold" />
        </Pressable>
      </View>

      <Modal visible={isOpen} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setPlace(null)}>
        {/* A tap anywhere else closes the list. */}
        <Pressable style={{ flex: 1 }} onPress={() => setPlace(null)} accessibilityLabel={t("common.close")}>
          {place ? (
            <View
              accessibilityRole="menu"
              style={{
                position: "absolute",
                left: place.x,
                top: up ? place.y - GAP - height : place.y + place.h + GAP,
                width: place.w,
                height,
                direction: rtl ? "rtl" : "ltr",
                overflow: "hidden",
                borderRadius: radius.card,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
                boxShadow: `0 6px 20px ${colors.shadow}`,
              }}
            >
              <ScrollView scrollEnabled={height < full} bounces={false}>
                {choices.map((c, i) => {
                  const on = c.value === value;
                  return (
                    <Pressable
                      key={c.value}
                      onPress={() => pick(c.value)}
                      accessibilityRole="menuitem"
                      accessibilityState={{ selected: on }}
                      style={({ pressed }) => ({
                        height: ROW,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: space.sm,
                        paddingHorizontal: space.md,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: colors.border,
                        backgroundColor: pressed ? colors.pressed : on ? colors.selectedTint : "transparent",
                      })}
                    >
                      {c.icon ? <Icon name={c.icon} size={20} color={on ? colors.brand : colors.textSecondary} /> : null}
                      <AppText variant={on ? "bodyStrong" : "body"} raw={c.raw} numberOfLines={1} style={{ flex: 1 }}>
                        {c.label}
                      </AppText>
                      {on ? <Icon name="gotIt" size={20} color={colors.brand} weight="bold" /> : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
        </Pressable>
      </Modal>
    </View>
  );
}
