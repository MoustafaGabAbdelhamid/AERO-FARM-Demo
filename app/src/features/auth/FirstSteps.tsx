// What a person sees once, before the app: choosing their own password, and one page about what they can do.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button, ButtonRow } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import type { IconName } from "@/components/Icon";
import { Lead } from "@/components/List";
import { LanguageChoice } from "@/components/SettingsChoices";
import { space } from "@/constants/theme";
import { useAuth, type Role } from "./authStore";
import { PasswordForm } from "./PasswordForm";
import { useColors } from "@/lib/settings";

export function ChooseFirstPassword() {
  const colors = useColors();
  const { t } = useTranslation();
  const { signOut, changeMe } = useAuth();
  const insets = useSafeAreaInsets();
  return (
    <FormScroll style={{ backgroundColor: colors.page }} contentContainerStyle={{ width: "100%", maxWidth: 480, alignSelf: "center", padding: space.xl, paddingTop: insets.top + space.xl, gap: space.lg }}>
      <LanguageChoice onChosen={(language) => void changeMe({ language }).catch(() => {})} />
      <Lead icon="key" size={64} />
      <View style={{ gap: space.xs }}>
        <AppText variant="secondary">{t("password.first")}</AppText>
        <AppText variant="title" accessibilityRole="header">
          {t("password.chooseTitle")}
        </AppText>
        <AppText variant="body" color={colors.textSecondary}>
          {t("password.chooseBody")}
        </AppText>
      </View>
      <PasswordForm askCurrent={false} submit={t("password.saveAndGo")} onDone={() => {}} />
      <ButtonRow>
        <Button label={t("account.signOut")} kind="quiet" onPress={() => void signOut()} />
      </ButtonRow>
    </FormScroll>
  );
}

const POINTS: Record<Role, [IconName, IconName, IconName]> = {
  farm_owner: ["fields", "tapHint", "gotIt"],
  moderator: ["stressed", "history", "report"],
  inspector: ["gps", "camera", "send"],
  admin: ["addFarm", "addPerson", "report"],
};

export function Welcome({ role, onSkip }: { role: Role; onSkip: () => void }) {
  const colors = useColors();
  const { t } = useTranslation();
  const { changeMe } = useAuth();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    // Without a connection it comes once more at the next start; nobody has to wait for it.
    await changeMe({ seenWelcome: true }).catch(onSkip);
    setBusy(false);
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 480, alignSelf: "center", padding: space.xl, paddingTop: insets.top + space.xl, gap: space.xl }}>
        <View style={{ gap: space.xs }}>
          <AppText variant="secondary">{t("welcome.over")}</AppText>
          <AppText variant="title" accessibilityRole="header">
            {t(`welcome.${role}.title`)}
          </AppText>
          <AppText variant="caption">{t("welcome.once")}</AppText>
        </View>
        {([1, 2, 3] as const).map((n) => (
          <View key={n} style={{ flexDirection: "row", gap: space.lg }}>
            <Lead icon={POINTS[role][n - 1]} size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="section">{t(`welcome.${role}.what${n}`)}</AppText>
              <AppText variant="body" color={colors.textSecondary}>
                {t(`welcome.${role}.how${n}`)}
              </AppText>
            </View>
          </View>
        ))}
      </FormScroll>
      <BottomBar>
        <Button label={t("welcome.start")} onPress={() => void start()} disabled={busy} />
      </BottomBar>
    </View>
  );
}
