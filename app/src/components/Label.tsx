// Small labels and message boxes, in five tones: info, warning, success, danger, plain.
import { View } from "react-native";

import { fonts, radius, space } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon, type IconName } from "./Icon";
import { toneColors, type Tone } from "./List";
import { useColors } from "@/lib/settings";

/** A few words about something: "Waiting for review", "Clouds this week". A state is a StatusChip. */
export function Tag({ text, tone = "plain", icon }: { text: string; tone?: Tone; icon?: IconName }) {
  const c = toneColors(useColors(), tone);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: radius.chip,
        backgroundColor: c.tint,
      }}
    >
      {icon ? <Icon name={icon} size={16} color={c.text} /> : null}
      <AppText variant="small" color={c.text} style={{ fontFamily: fonts.semibold, flexShrink: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

const ICON: Record<Tone, IconName> = { info: "info", warning: "stressed", success: "healthy", danger: "critical", plain: "info" };

/** A message box: what happened, and what to do. written: the body is somebody's own words, shown exactly so. */
export function Banner({ tone = "info", icon, title, body, children, written }: { tone?: Tone; icon?: IconName; title: string; body?: string; children?: React.ReactNode; written?: boolean }) {
  const c = toneColors(useColors(), tone);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingVertical: space.md, borderRadius: radius.card, backgroundColor: c.tint }}
    >
      <Icon name={icon ?? ICON[tone]} size={22} color={c.text} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="secondary" color={c.text} style={{ fontFamily: fonts.semibold }}>
          {title}
        </AppText>
        {body ? (
          <AppText variant="caption" color={c.text} raw={written}>
            {body}
          </AppText>
        ) : null}
        {children ? <View style={{ marginTop: space.sm }}>{children}</View> : null}
      </View>
    </View>
  );
}
