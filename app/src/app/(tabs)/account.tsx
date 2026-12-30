import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Button, IconButton } from "@/components/Button";
import { LanguageList, LookList } from "@/components/SettingsLists";
import { Icon } from "@/components/Icon";
import { askFirst } from "@/components/Popup";
import { colors, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";

// Who is logged in, the language and the look (light / dark / same as the phone), and logging out.
export default function AccountScreen() {
  const { t } = useTranslation();
  const { profile, signOut } = useAuth();
  const router = useRouter();

  // Ask first: a wrong tap shouldn't log out someone who may not remember the password.
  const confirmSignOut = () =>
    askFirst({ icon: "logOut", tone: "warning", title: t("account.signOutTitle"), body: t("account.signOutConfirm"), yes: t("account.signOut"), onYes: () => void signOut() });

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colors.page }}
    >
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
          {/* The admin comes here by a button, not by the menu. */}
          {profile?.role === "admin" ? <IconButton icon="back" label={t("common.goBack")} onPress={() => (router.canGoBack() ? router.back() : router.navigate("/"))} /> : null}
          <AppText variant="title" accessibilityRole="header">
            {t("account.title")}
          </AppText>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: space.md,
            padding: space.lg,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
          }}
        >
          <Icon name="account" size={40} color={colors.brand} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">{profile?.full_name ?? "…"}</AppText>
            {profile ? (
              <AppText variant="secondary">
                {t(`account.role.${profile.role}`)}
              </AppText>
            ) : null}
            {profile ? (
              <AppText variant="caption">
                {t("account.username", { username: profile.username })}
              </AppText>
            ) : null}
          </View>
        </View>

        <View
          style={{
            gap: space.lg,
            padding: space.lg,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
          }}
        >
          <LanguageList />
          <LookList />
        </View>

        <View style={{ flexDirection: "row" }}>
          <Button
            label={t("account.signOut")}
            icon="logOut"
            kind="secondary"
            onPress={confirmSignOut}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
