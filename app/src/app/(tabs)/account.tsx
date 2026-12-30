// Who is logged in, the language and the look (light, dark, or like the phone), and logging out.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { Card } from "@/components/List";
import { askFirst } from "@/components/Popup";
import { RolePage } from "@/components/RolePage";
import { LanguageChoice, LookChoice } from "@/components/SettingsChoices";
import { colors } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";

export default function AccountScreen() {
  const { t } = useTranslation();
  const { profile, signOut } = useAuth();
  const router = useRouter();

  // Ask first: a wrong tap shouldn't log out someone who may not remember the password.
  const confirmSignOut = () =>
    askFirst({ icon: "logOut", tone: "warning", title: t("account.signOutTitle"), body: t("account.signOutConfirm"), yes: t("account.signOut"), onYes: () => void signOut() });

  return (
    <RolePage
      over={profile ? t(`account.role.${profile.role}`) : undefined}
      title={profile?.full_name ?? t("tabs.account")}
      sub={profile?.username}
      // The admin comes here by a button, not by the menu, so there is a button back.
      end={
        profile?.role === "admin" ? (
          <IconButton icon="close" label={t("common.goBack")} color={colors.heroText} fill={colors.heroTile} onPress={() => (router.canGoBack() ? router.back() : router.navigate("/"))} />
        ) : undefined
      }
    >
      <AppText variant="section" accessibilityRole="header">
        {t("account.app")}
      </AppText>
      <Card>
        <LanguageChoice label={t("account.language")} />
        <LookChoice />
      </Card>
      <ButtonRow>
        <Button label={t("account.signOut")} icon="logOut" kind="secondary" onPress={confirmSignOut} />
      </ButtonRow>
      <AppText variant="caption">{t("account.close")}</AppText>
    </RolePage>
  );
}
