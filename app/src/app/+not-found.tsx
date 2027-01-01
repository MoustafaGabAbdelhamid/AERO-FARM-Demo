// A wrong address: our own page in the person's language, with a way back.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Lead } from "@/components/List";
import { space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { useColors } from "@/lib/settings";

export default function NotFound() {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const { session } = useAuth();
  return (
    <View style={{ flex: 1, justifyContent: "center", backgroundColor: colors.page }}>
      <View style={{ width: "100%", maxWidth: 480, alignSelf: "center", padding: space.xl, gap: space.lg }}>
        <Lead icon="notFound" size={76} />
        <AppText variant="title" accessibilityRole="header">
          {t("notFound.title")}
        </AppText>
        <AppText variant="body" color={colors.textSecondary}>
          {t("notFound.body")}
        </AppText>
        <Button label={t("notFound.start")} onPress={() => router.replace(session ? "/" : "/login")} inline />
      </View>
    </View>
  );
}
