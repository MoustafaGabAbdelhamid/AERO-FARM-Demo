import { Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/Icon";
import { colors, fonts } from "@/constants/theme";
import { useAlerts } from "@/features/alerts/alertsStore";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { useSettings } from "@/lib/settings";

export default function TabsLayout() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const newAlerts = useAlerts().fresh.length;
  const role = useAuth().profile?.role;
  const { rtl } = useSettings();
  // Farm owners with one farm see "My farm"; with several, "My farms".
  const farmCount = new Set((useFields().data ?? []).map((f) => f.farmId)).size;
  // Each role sees only its own tabs: alerts are for farm owners; the admin's home is the dashboard.
  const homeTitle =
    role === "farm_owner"
      ? farmCount > 1
        ? t("tabs.myFarms")
        : t("tabs.myFarm")
      : role === "inspector"
        ? t("tabs.inspect")
        : role === "admin"
          ? t("tabs.dashboard")
          : t("tabs.farms");
  const homeIcon = role === "admin" ? "dashboard" : "fields";
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: "fade",
        // Each tab is its own native container: Arabic lays it out right to left too.
        sceneStyle: { direction: rtl ? "rtl" : "ltr" },
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 22 },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          height: 72 + insets.bottom,
          paddingTop: 8,
          paddingBottom: 8 + insets.bottom,
        },
        tabBarAllowFontScaling: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: homeTitle,
          tabBarIcon: ({ color, focused }) => <Icon name={homeIcon} color={color as string} size={26} weight={focused ? "fill" : "regular"} />,
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: t("tabs.alerts"),
          href: role === "farm_owner" ? undefined : null,
          // The number of new alerts, so the farm owner sees there is something to read.
          tabBarBadge: newAlerts > 0 ? newAlerts : undefined,
          tabBarIcon: ({ color, focused }) => <Icon name="alerts" color={color as string} size={26} weight={focused ? "fill" : "regular"} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t("tabs.account"),
          tabBarIcon: ({ color, focused }) => (
            <Icon name="account" color={color as string} size={26} weight={focused ? "fill" : "regular"} />
          ),
        }}
      />
    </Tabs>
  );
}
