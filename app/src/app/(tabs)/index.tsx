import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";

import { AppText } from "@/components/AppText";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { FieldsHomeScreen } from "@/features/fields/FieldsHomeScreen";
import { InspectorHomeScreen } from "@/features/inspector/InspectorHomeScreen";
import { ModeratorHomeScreen } from "@/features/moderator/ModeratorHomeScreen";
import { AdminHomeScreen } from "@/features/admin/AdminHomeScreen";
import { useColors } from "@/lib/settings";

// Each role has its own home: the admin a dashboard to manage the app, moderators the farm
// view (3 weeks per parcel), inspectors their parcels and reports, farm owners the simple view.
export default function HomeRoute() {
  const colors = useColors();
  const { t } = useTranslation();
  const { profile, profileFailed, retryProfile } = useAuth();
  if (profileFailed)
    return (
      <View style={{ flex: 1, backgroundColor: colors.page, justifyContent: "center", padding: space.lg }}>
        <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={retryProfile} />
      </View>
    );
  if (!profile)
    return (
      <View style={{ flex: 1, backgroundColor: colors.page, alignItems: "center", justifyContent: "center", gap: space.md }}>
        <ActivityIndicator size="large" color={colors.brand} />
        <AppText variant="secondary">{t("common.loading")}</AppText>
      </View>
    );
  if (profile.role === "admin") return <AdminHomeScreen />;
  if (profile.role === "moderator") return <ModeratorHomeScreen />;
  if (profile.role === "inspector") return <InspectorHomeScreen />;
  return <FieldsHomeScreen />;
}
