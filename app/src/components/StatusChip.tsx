// A state shown the safe way: a colour, an icon and a word together, never colour alone.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { stateOf, type Status } from "@/constants/labels";
import { fonts, radius, space } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon } from "./Icon";
import { useLooks } from "@/lib/settings";

type Props = { status: Status; size?: "md" | "sm"; text?: string }; // text: other words for the state

export function StatusChip({ status, size = "md", text }: Props) {
  const { t } = useTranslation();
  const s = useLooks().STATUS[status];
  const small = size === "sm";

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 6,
        paddingHorizontal: small ? 9 : space.md,
        paddingVertical: small ? 3 : 6,
        borderRadius: radius.chip,
        backgroundColor: s.tint,
      }}
    >
      <Icon name={s.icon} size={small ? 17 : 21} color={s.text} />
      <AppText variant={small ? "caption" : "bodyStrong"} color={s.text} style={{ fontFamily: fonts.semibold }}>
        {text ?? t(`state.${stateOf(status)}`)}
      </AppText>
    </View>
  );
}
