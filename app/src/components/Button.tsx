// The app's one button: big (48 dp or more), icon + word, never an icon alone.
// "primary" = the one main action of a card; "secondary" = outlined, for the second choice.
import { Pressable } from "react-native";

import { colors, radius, space, touch } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon, type IconName } from "./Icon";

type Props = {
  label: string;
  icon: IconName;
  onPress: () => void;
  kind?: "primary" | "secondary";
  hint?: string; // read by screen readers: what happens on tap
  disabled?: boolean; // e.g. while saving
};

export function Button({
  label,
  icon,
  onPress,
  kind = "primary",
  hint,
  disabled,
}: Props) {
  const primary = kind === "primary";
  const fg = primary ? colors.onBrand : colors.brand;
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: touch.min + 4,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: space.sm,
        paddingHorizontal: space.md,
        borderRadius: radius.card,
        borderWidth: 2,
        borderColor: colors.brand,
        backgroundColor: primary
          ? colors.brand
          : pressed
            ? colors.selectedTint
            : colors.card,
        opacity: disabled ? 0.45 : primary && pressed ? 0.85 : 1,
      })}
    >
      <AppText variant="bodyStrong" color={fg}>
        {label}
      </AppText>
      <Icon name={icon} size={22} color={fg} />
    </Pressable>
  );
}
