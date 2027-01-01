// On a computer: the places of the person's role, always in sight at the side, with the number of what waits.
import { usePathname, useRouter, useLocalSearchParams, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { fonts, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { usePlaces, type Place } from "@/features/places";
import { shown } from "@/lib/names";
import { onEnter } from "@/lib/onEnter";
import { AppText } from "./AppText";
import { Icon } from "./Icon";
import { useColors } from "@/lib/settings";

export function SideMenu() {
  const colors = useColors();
  const { t } = useTranslation();
  const { profile } = useAuth();
  const places = usePlaces(true);
  const here = usePathname();
  const { part } = useLocalSearchParams<{ part?: string }>();
  const address = part ? `${here}?part=${part}` : here;
  const isHere = (p: Place): boolean => p.href === address || !!p.also?.some((a) => here.startsWith(a)) || (p.href === "/reports?part=check" && address === "/reports");
  if (!profile) return null;
  return (
    <View role="navigation" aria-label={t("menu.name")} style={{ width: 230, backgroundColor: colors.hero }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: space.lg, gap: 4 }}>
        <View style={{ gap: 2, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.lg }}>
          <AppText variant="bodyStrong" color={colors.heroText}>
            {profile.full_name}
          </AppText>
          <AppText variant="caption" color={colors.heroTextSecondary} raw>
            {profile.username}
          </AppText>
        </View>
        {places.map((p) => (
          <Item key={p.href} place={p} on={isHere(p)} />
        ))}
        <View style={{ flex: 1, minHeight: space.lg }} />
        <Item place={{ title: t("tabs.account"), icon: "account", href: "/account" }} on={here === "/account"} />
      </ScrollView>
    </View>
  );
}

function Item({ place, on }: { place: Place; on: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const words = on ? colors.onHeroButton : colors.heroText;
  return (
    <Pressable
      onPress={() => router.navigate(place.href as Href)}
      {...onEnter(() => router.navigate(place.href as Href))}
      role="link"
      aria-current={on ? "page" : undefined}
      accessibilityLabel={place.count ? `${place.title}, ${place.count}` : place.title}
      style={({ pressed }) => ({ minHeight: 46, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, borderRadius: radius.card, backgroundColor: on ? colors.heroButton : pressed ? colors.heroTile : "transparent" })}
    >
      <Icon name={place.icon} size={22} color={words} weight={on ? "fill" : "regular"} />
      <AppText variant="secondary" color={words} style={{ flex: 1, fontFamily: fonts.semibold }}>
        {place.title}
      </AppText>
      {place.count ? (
        <View style={{ minWidth: 26, height: 26, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: on ? colors.brand : colors.heroButton }}>
          <AppText variant="small" color={on ? colors.onBrand : colors.onHeroButton} style={{ fontFamily: fonts.semibold }}>
            {shown(String(place.count))}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}
