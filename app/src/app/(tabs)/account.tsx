import { useTranslation } from "react-i18next";
import { Alert, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { ChoiceChips } from "@/components/Form";
import { Icon } from "@/components/Icon";
import { colors, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { useSettings, type ThemeChoice } from "@/lib/settings";
import type { Lang } from "@/lib/i18n";

// Who is logged in, the language and the look (light / dark / same as the phone), and logging out.
export default function AccountScreen() {
  const { t } = useTranslation();
  const { profile, signOut } = useAuth();
  const { theme, setTheme, language, setLanguage } = useSettings();


  // Ask first: a wrong tap shouldn't log out someone who may not remember the password.
  const confirmSignOut = () => {
    if (Platform.OS === "web") {
      if (window.confirm(t("account.signOutConfirm"))) signOut();
      return;
    }
    Alert.alert(t("account.signOut"), t("account.signOutConfirm"), [
      { text: t("account.cancel"), style: "cancel" },
      { text: t("account.signOut"), style: "destructive", onPress: signOut },
    ]);
  };

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colors.page }}
    >
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <AppText variant="title" accessibilityRole="header">
          {t("account.title")}
        </AppText>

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
          <ChoiceChips<Lang>
            label={t("account.language")}
            value={language}
            onChange={setLanguage}
            choices={[
              // Each language is named in its own words, the same in both languages.
              { value: "en", label: "English", raw: true },
              { value: "ar", label: "العربية", raw: true },
            ]}
          />
          <ChoiceChips<ThemeChoice>
            label={t("account.look")}
            value={theme}
            onChange={setTheme}
            choices={[
              { value: "light", label: t("account.lookLight") },
              { value: "dark", label: t("account.lookDark") },
              { value: "system", label: t("account.lookSystem") },
            ]}
          />
        </View>

        <View style={{ flexDirection: "row" }}>
          <Button
            label={t("account.signOut")}
            icon="close"
            kind="secondary"
            onPress={confirmSignOut}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
