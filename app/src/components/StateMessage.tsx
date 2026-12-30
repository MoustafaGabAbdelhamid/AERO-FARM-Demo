// Shared empty / error message: an icon, a title, one line of help, and an optional action.
import { View } from "react-native";

import { space } from "@/constants/theme";
import { AppText } from "./AppText";
import { Button } from "./Button";
import type { IconName } from "./Icon";
import { Lead } from "./List";

type Props = {
  icon: IconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function StateMessage({ icon, title, body, actionLabel, onAction }: Props) {
  return (
    <View style={{ flexGrow: 1, alignItems: "center", justifyContent: "center", paddingVertical: space.xxl, paddingHorizontal: space.lg, gap: space.md }}>
      <Lead icon={icon} size={72} tone={icon === "offline" ? "warning" : "info"} />
      {title ? (
        <AppText variant="section" accessibilityRole="header" style={{ textAlign: "center" }}>
          {title}
        </AppText>
      ) : null}
      <AppText variant="secondary" style={{ textAlign: "center" }}>
        {body}
      </AppText>
      {actionLabel && onAction ? (
        <View style={{ alignItems: "center" }}>
          <Button label={actionLabel} icon={icon === "offline" ? "refresh" : undefined} onPress={onAction} inline />
        </View>
      ) : null}
    </View>
  );
}
