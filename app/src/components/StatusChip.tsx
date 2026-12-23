// A status shown the safe way: tinted background + border + icon + word.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { STATUS, stateOf, type Status } from "@/constants/labels";
import { fonts, radius, space } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon } from "./Icon";

type Props = { status: Status; size?: "md" | "sm" };

export function StatusChip({ status, size = "md" }: Props) {
  const { t } = useTranslation();
  const s = STATUS[status];
  const small = size === "sm";

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: space.xs,
        paddingHorizontal: small ? space.sm : space.md,
        paddingVertical: small ? 2 : space.xs,
        borderRadius: radius.pill,
        borderWidth: 1.5,
        borderStyle: s.dashed ? "dashed" : "solid",
        borderColor: s.border,
        backgroundColor: s.tint,
      }}
    >
      <Icon name={s.icon} size={small ? 16 : 18} color={s.text} />
      <AppText variant={small ? "caption" : "secondary"} color={s.text} style={{ fontFamily: fonts.semibold }}>
        {t(`state.${stateOf(status)}`)}
      </AppText>
    </View>
  );
}
