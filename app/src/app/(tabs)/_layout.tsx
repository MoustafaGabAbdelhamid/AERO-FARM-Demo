import { Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Icon, type IconName } from "@/components/Icon";
import { TopBar } from "@/components/TopBar";
import { fonts } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { usePlaces } from "@/features/places";
import { useSettings, useColors } from "@/lib/settings";
import { useWide } from "@/lib/useWide";
import { shown } from "@/lib/names";

// Each role sees only its own places. The admin has four, so Account is a button at the top of them.
export default function TabsLayout() {
  const colors = useColors();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { rtl } = useSettings();
  const labelSize = useWindowDimensions().width < 350 ? 13 : 14; // four names on a very small phone
  const role = useAuth().profile?.role;
  const isAdmin = role === "admin";
  const wide = useWide();
  const places = new Map(usePlaces(false).map((p) => [p.href, p]));
  const at = (href: string, icon: IconName = "fields") => {
    const p = places.get(href);
    return look(p?.title ?? "", p?.icon ?? icon, p?.count);
  };
  const look = (title: string, icon: IconName, count = 0) => ({
    title,
    tabBarBadge: count > 0 ? shown(String(count)) : undefined,
    tabBarLabel: ({ color }: { color: unknown }) => (
      <AppText variant="small" color={color as string} numberOfLines={1} allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: labelSize, lineHeight: 22, marginTop: 2, textAlign: "center" }}>
        {title}
      </AppText>
    ),
    tabBarIcon: ({ color, focused }: { color: unknown; focused: boolean }) => (
      <View style={{ paddingHorizontal: 16, paddingVertical: 3, borderRadius: 9, backgroundColor: focused ? colors.selectedTint : "transparent" }}>
        <Icon name={icon} color={color as string} size={24} weight={focused ? "fill" : "regular"} />
      </View>
    ),
  });
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: wide, // on a computer, one slim bar is on top of every page
        header: () => <TopBar />,
        animation: "fade",
        // Each tab is its own native container: Arabic lays it out right to left too.
        sceneStyle: { direction: rtl ? "rtl" : "ltr" },
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarIconStyle: { width: 60, height: 30 },
        tabBarBadgeStyle: { backgroundColor: colors.danger, color: colors.onDanger, fontFamily: fonts.semibold, fontSize: 13 },
        tabBarStyle: {
          display: wide ? "none" : "flex", // the side menu has these places
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          height: 80 + insets.bottom,
          paddingTop: 8,
          paddingBottom: 8 + insets.bottom,
        },
      }}
    >
      <Tabs.Screen name="index" options={at("/")} />
      <Tabs.Protected guard={isAdmin}>
        <Tabs.Screen name="reports" options={at("/reports")} />
      </Tabs.Protected>
      <Tabs.Protected guard={isAdmin || (wide && role === "moderator")}>
        <Tabs.Screen name="farms" options={at("/farms")} />
      </Tabs.Protected>
      <Tabs.Protected guard={isAdmin}>
        <Tabs.Screen name="people" options={at("/people")} />
      </Tabs.Protected>
      <Tabs.Protected guard={role === "moderator"}>
        <Tabs.Screen name="suggestions" options={at("/suggestions")} />
      </Tabs.Protected>
      <Tabs.Protected guard={role === "inspector"}>
        <Tabs.Screen name="map" options={at("/map")} />
      </Tabs.Protected>
      <Tabs.Protected guard={role === "farm_owner"}>
        <Tabs.Screen name="alerts" options={at("/alerts")} />
      </Tabs.Protected>
      <Tabs.Screen name="account" options={{ ...look(t("tabs.account"), "account"), href: isAdmin ? null : undefined }} />
    </Tabs>
  );
}
