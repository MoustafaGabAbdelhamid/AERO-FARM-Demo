// A card, and a card made of rows.
import { Children, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { radius, space, type Palette } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon, type IconName } from "./Icon";
import { useColors } from "@/lib/settings";

export function Card({ children, borderColor }: { children: ReactNode; borderColor?: string }) {
  const colors = useColors();
  return (
    <View
      style={{
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: borderColor ? 2 : 1,
        borderColor: borderColor ?? colors.border,
        backgroundColor: colors.card,
      }}
    >
      {children}
    </View>
  );
}

/** Rows in one card, with a line between them. */
export function List({ children }: { children: ReactNode }) {
  const colors = useColors();
  const rows = Children.toArray(children);
  return (
    <View style={{ borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null}>
          {row}
        </View>
      ))}
    </View>
  );
}

type RowProps = {
  title: string;
  sub?: string;
  lead?: ReactNode; // a picture, or <Lead icon="…" />
  labels?: ReactNode; // StatusChip and Tag, under the text
  end?: ReactNode; // a button or a number at the end of the row
  onPress?: () => void; // makes the whole row a button, with an arrow
  selected?: boolean;
  role?: "button" | "radio" | "checkbox";
  hint?: string;
};

export function ListRow({ title, sub, lead, labels, end, onPress, selected, role = "button", hint }: RowProps) {
  const colors = useColors();
  const content = (pressed: boolean) => (
    <View
      style={{
        minHeight: 60,
        flexDirection: "row",
        alignItems: labels ? "flex-start" : "center",
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        backgroundColor: pressed ? colors.pressed : selected ? colors.selectedTint : "transparent",
      }}
    >
      {lead}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        {sub ? <AppText variant="caption">{sub}</AppText> : null}
        {labels ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}>{labels}</View> : null}
      </View>
      {end}
      {onPress && role === "button" ? <Icon name="forward" size={20} color={colors.textSecondary} weight="bold" /> : null}
    </View>
  );
  if (!onPress) return content(false);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityHint={hint}
      accessibilityState={role === "button" ? { selected: !!selected } : { checked: !!selected }}
      aria-checked={role === "button" ? undefined : !!selected} // the browser reads only this one
    >
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
}

export type Tone = "info" | "warning" | "success" | "danger" | "plain";
export const toneColors = (colors: Palette, tone: Tone) =>
  ({
    info: { tint: colors.selectedTint, text: colors.brand },
    warning: { tint: colors.warningTint, text: colors.warningText },
    success: { tint: colors.successTint, text: colors.successText },
    danger: { tint: colors.dangerTint, text: colors.dangerText },
    plain: { tint: colors.sunk, text: colors.textSecondary },
  })[tone];

/** The square with an icon at the start of a row. */
export function Lead({ icon, tone = "info", size = 44 }: { icon: IconName; tone?: Tone; size?: number }) {
  const colors = useColors();
  const c = toneColors(colors, tone);
  return (
    <View style={{ width: size, height: size, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: c.tint }}>
      <Icon name={icon} size={Math.round(size * 0.55)} color={c.text} />
    </View>
  );
}

/** The mark of a choice in a list: a tick, or a dot when only one can be chosen. */
export function ChoiceMark({ on, one = false }: { on: boolean; one?: boolean }) {
  const colors = useColors();
  return (
    <View
      style={{
        width: 26,
        height: 26,
        borderRadius: one ? 13 : 7,
        borderWidth: 2,
        borderColor: on ? colors.brand : colors.fieldBorder,
        backgroundColor: on && !one ? colors.brand : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {on ? one ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors.brand }} /> : <Icon name="gotIt" size={16} color={colors.onBrand} weight="bold" /> : null}
    </View>
  );
}
