// "This week / Next week / Week after" buttons, each with its date. Used on the farm view and
// the parcel screen; they change which week the colours show.
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { colors, fonts, radius, space, touch } from "@/constants/theme";
import { PERIOD_OFFSET_DAYS, PERIODS, type Period } from "@/features/fields/types";
import { shortDate } from "@/lib/dates";

export function WeekButtons({ value, onChange, pictureDate }: { value: Period; onChange: (p: Period) => void; pictureDate?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: space.xs }}>
      {PERIODS.map((p) => {
        const on = p === value;
        return (
          <Pressable
            key={p}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(p)}
            style={{
              flex: 1,
              minHeight: touch.min,
              alignItems: "center",
              justifyContent: "center",
              paddingVertical: space.xs,
              borderRadius: radius.card,
              borderWidth: 2,
              borderColor: colors.brand,
              backgroundColor: on ? colors.brand : colors.card,
            }}
          >
            <AppText variant="secondary" color={on ? colors.onBrand : colors.brand} style={{ fontFamily: fonts.semibold }}>
              {t(`moderator.period.${p}`)}
            </AppText>
            {pictureDate ? (
              <AppText variant="caption" color={on ? colors.onBrand : colors.textSecondary}>
                {shortDate(pictureDate, PERIOD_OFFSET_DAYS[p], i18n.language)}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
