// A compact condition for the moderator's tables: icon + word on the condition's tint.
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";
import { STATUS, stateOf, type Status } from "@/constants/labels";
import { fonts, radius, space } from "@/constants/theme";

// iconOnly: for narrow places (the history strip); the word is still read out by screen readers.
export function StatusCell({ status, iconOnly = false }: { status: Status; iconOnly?: boolean }) {
  const { t } = useTranslation();
  const s = STATUS[status];
  return (
    <View
      accessible={iconOnly}
      accessibilityLabel={iconOnly ? t(`state.${stateOf(status)}`) : undefined}
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        minHeight: 36,
        paddingHorizontal: space.xs,
        borderRadius: radius.card - 4,
        borderWidth: 1.5,
        borderStyle: s.dashed ? "dashed" : "solid",
        borderColor: s.border,
        backgroundColor: s.tint,
      }}
    >
      <Icon name={s.icon} size={iconOnly ? 20 : 16} color={s.text} />
      {iconOnly ? null : (
      <AppText
        variant="caption"
        color={s.text}
        numberOfLines={1}
        style={{ fontFamily: fonts.semibold, flexShrink: 1 }}
      >
        {t(`state.${stateOf(status)}`)}
      </AppText>
      )}
    </View>
  );
}
