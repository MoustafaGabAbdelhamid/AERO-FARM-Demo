import { useQuery } from "@tanstack/react-query";
import { Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Icon, type IconName } from "@/components/Icon";
import { colors, fonts } from "@/constants/theme";
import { useAlerts } from "@/features/alerts/alertsStore";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { useMyRequests } from "@/features/inspector/hooks";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { isToDo } from "@/features/inspector/requestStyle";
import { useSettings } from "@/lib/settings";
import { shown } from "@/lib/names";

// Each role sees only its own places. The admin has four, so Account is a button at the top of them.
export default function TabsLayout() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { rtl } = useSettings();
  const labelSize = useWindowDimensions().width < 350 ? 13 : 14; // four names on a very small phone
  const role = useAuth().profile?.role;
  const isAdmin = role === "admin";
  const newAlerts = useAlerts().fresh.length;
  const reports = useQuery({ queryKey: ["inspections", "waiting"], queryFn: () => inspectionsRepo.list({ waitingOnly: true }), enabled: isAdmin });
  const toDo = (useMyRequests(role === "inspector").data ?? []).filter(isToDo).length;
  // Farm owners with one farm see "My farm"; with several, "My farms".
  const farmCount = new Set((useFields().data ?? []).map((f) => f.farmId)).size;
  const home: { title: string; icon: IconName } =
    role === "farm_owner"
      ? { title: t(farmCount > 1 ? "tabs.myFarms" : "tabs.myFarm"), icon: "fields" }
      : role === "inspector"
        ? { title: t("tabs.inspect"), icon: "report" }
        : isAdmin
          ? { title: t("tabs.dashboard"), icon: "dashboard" }
          : { title: t("tabs.farms"), icon: "fields" };
  const place = (title: string, icon: IconName, count = 0) => ({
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
        headerShown: false,
        animation: "fade",
        // Each tab is its own native container: Arabic lays it out right to left too.
        sceneStyle: { direction: rtl ? "rtl" : "ltr" },
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarIconStyle: { width: 60, height: 30 },
        tabBarBadgeStyle: { backgroundColor: colors.danger, color: colors.onDanger, fontFamily: fonts.semibold, fontSize: 13 },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          height: 80 + insets.bottom,
          paddingTop: 8,
          paddingBottom: 8 + insets.bottom,
        },
      }}
    >
      <Tabs.Screen name="index" options={place(home.title, home.icon, role === "inspector" ? toDo : 0)} />
      <Tabs.Protected guard={isAdmin}>
        <Tabs.Screen name="reports" options={place(t("tabs.reports"), "report", reports.data?.length)} />
        <Tabs.Screen name="farms" options={place(t("tabs.farms"), "fields")} />
        <Tabs.Screen name="people" options={place(t("tabs.people"), "people")} />
      </Tabs.Protected>
      <Tabs.Protected guard={role === "inspector"}>
        <Tabs.Screen name="map" options={place(t("tabs.map"), "fields")} />
      </Tabs.Protected>
      <Tabs.Protected guard={role === "farm_owner"}>
        <Tabs.Screen name="alerts" options={place(t("tabs.alerts"), "alerts", newAlerts)} />
      </Tabs.Protected>
      <Tabs.Screen name="account" options={{ ...place(t("tabs.account"), "account"), href: isAdmin ? null : undefined }} />
    </Tabs>
  );
}
