// On a computer: the places of the person's role, always in sight at the side, with the number of what waits.
import { Image } from "expo-image";
import { useRouter, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { fonts, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { useHere, type Place } from "@/features/places";
import { shown } from "@/lib/names";
import { onEnter } from "@/lib/onEnter";
import { useColors } from "@/lib/settings";
import { AppText } from "./AppText";
import { Icon } from "./Icon";

export function SideMenu() {
  const colors = useColors();
  const { t } = useTranslation();
  const { profile } = useAuth();
  const { places, here } = useHere();
  if (!profile) return null;
  return (
    <View role="navigation" aria-label={t("menu.name")} style={{ width: 244, backgroundColor: colors.card, borderEndWidth: 1, borderColor: colors.border }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.md, paddingVertical: space.lg, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingBottom: space.lg }}>
          <Image source={require("../../assets/images/icon.png")} style={{ width: 32, height: 32, borderRadius: radius.chip }} />
          <AppText variant="bodyStrong" style={{ fontSize: 17 }} raw>
            AERO-FARM
          </AppText>
        </View>
        {places.map((p) => (
          <View key={p.href} style={{ gap: 2 }}>
            {p.group ? (
              <AppText variant="caption" style={{ paddingHorizontal: space.md, paddingTop: space.lg, paddingBottom: space.xs }}>
                {p.group}
              </AppText>
            ) : null}
            <Item place={p} on={here === p} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Item({ place, on }: { place: Place; on: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const words = on ? colors.brand : colors.textSecondary;
  return (
    <Pressable
      onPress={() => router.navigate(place.href as Href)}
      {...onEnter(() => router.navigate(place.href as Href))}
      role="link"
      aria-current={on ? "page" : undefined}
      accessibilityLabel={place.count ? `${place.title}, ${place.count}` : place.title}
      style={({ pressed }) => ({ minHeight: 42, flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: space.md, borderRadius: radius.chip, backgroundColor: on ? colors.selectedTint : pressed ? colors.pressed : "transparent" })}
    >
      <Icon name={place.icon} size={21} color={words} weight={on ? "fill" : "regular"} />
      <AppText variant="body" color={words} style={{ flex: 1, ...(on ? { fontFamily: fonts.semibold } : null) }}>
        {place.title}
      </AppText>
      {place.count ? (
        <View style={{ minWidth: 24, height: 22, paddingHorizontal: 7, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: colors.warningTint }}>
          <AppText variant="caption" color={colors.warningText} style={{ fontFamily: fonts.semibold }}>
            {shown(String(place.count))}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}
