// The app's one button: big (52 dp), and always with words. An icon alone is an IconButton.
//   primary    the one main action of a page
//   secondary  outlined: the second choice
//   soft       a helpful extra
//   danger     something that can't be undone
//   dangerQuiet  the way to a danger, before the question
//   quiet      only words: "Go back", "Not now"
import { Pressable, View } from "react-native";

import { radius, space, touch, type Palette } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon, type IconName } from "./Icon";
import { useColors } from "@/lib/settings";
import { useWide } from "@/lib/useWide";

export type ButtonKind = "primary" | "secondary" | "soft" | "danger" | "dangerQuiet" | "quiet";

const look = (colors: Palette, kind: ButtonKind) =>
  ({
    primary: { fill: colors.brand, edge: colors.brand, words: colors.onBrand },
    secondary: { fill: colors.card, edge: colors.brand, words: colors.brand },
    soft: { fill: colors.selectedTint, edge: colors.selectedTint, words: colors.brand },
    danger: { fill: colors.danger, edge: colors.danger, words: colors.onDanger },
    dangerQuiet: { fill: colors.card, edge: colors.dangerText, words: colors.dangerText },
    quiet: { fill: "transparent", edge: "transparent", words: colors.brand },
  })[kind];

type Props = {
  label: string;
  icon?: IconName;
  onPress: () => void;
  kind?: ButtonKind;
  hint?: string; // read by screen readers: what happens on tap
  disabled?: boolean; // e.g. while saving
  small?: boolean; // 44 dp: inside a card or a row
  inline?: boolean; // as wide as its words, instead of the whole row
};

export function Button({ label, icon, onPress, kind = "primary", hint, disabled, small, inline }: Props) {
  const colors = useColors();
  const wide = useWide();
  const c = disabled ? { fill: colors.sunk, edge: colors.sunk, words: colors.textSecondary } : look(colors, kind);
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        ...(inline ? { alignSelf: "flex-start" as const } : { flexGrow: 1, flexShrink: 1, flexBasis: "auto" as const }),
        minHeight: wide ? (small ? 38 : 42) : small ? touch.small : touch.min + 4,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: space.sm,
        paddingHorizontal: inline ? space.lg : small ? space.sm : space.md,
        paddingVertical: space.xs,
        borderRadius: radius.card,
        borderWidth: 1.5,
        borderColor: c.edge,
        backgroundColor: c.fill,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={small ? 20 : 22} color={c.words} /> : null}
      <AppText variant="bodyStrong" color={c.words} style={{ textAlign: "center", flexShrink: 1 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Buttons beside each other; when their words don't fit on one line, one under the other. */
export function ButtonRow({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{children}</View>;
}

/** A button that is only a picture, for things everybody knows: back, close, my place. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
  fill = "transparent",
  size = 24,
}: {
  icon: IconName;
  label: string; // for screen readers
  onPress: () => void;
  color?: string;
  fill?: string;
  size?: number;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: touch.small,
        height: touch.small,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radius.card,
        backgroundColor: fill,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={size} color={color ?? colors.text} weight="bold" />
    </Pressable>
  );
}
