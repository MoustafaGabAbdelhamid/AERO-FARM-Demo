// Shared empty / error message: an icon, a title, one line of help, and an optional action.
import { Pressable, View } from "react-native";

import { colors, fonts, radius, space, touch } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon, type IconName } from "./Icon";

type Props = {
  icon: IconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function StateMessage({ icon, title, body, actionLabel, onAction }: Props) {
  return (
    <View style={{ alignItems: "center", paddingVertical: space.xxl, paddingHorizontal: space.xl, gap: space.sm }}>
      <Icon name={icon} size={44} color={colors.textSecondary} />
      <AppText variant="section" style={{ textAlign: "center" }}>
        {title}
      </AppText>
      <AppText variant="secondary" style={{ textAlign: "center" }}>
        {body}
      </AppText>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          style={({ pressed }) => ({
            marginTop: space.md,
            minHeight: touch.min,
            paddingHorizontal: space.xl,
            justifyContent: "center",
            borderRadius: radius.card,
            backgroundColor: colors.brand,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <AppText variant="bodyStrong" color={colors.onBrand} style={{ fontFamily: fonts.semibold }}>
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}
