// An empty system: what to do first, second and third.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Lead, List, ListRow } from "@/components/List";
import { space } from "@/constants/theme";

export function FirstThree({ farm, person }: { farm: boolean; person: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const steps = [
    { key: "farm", done: farm, href: "/admin/import" },
    { key: "person", done: person, href: "/admin/person/new" },
    { key: "give", done: false, href: "/people" },
  ] as const;
  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.start.title")}
      </AppText>
      <List>
        {steps.map((s, i) => (
          <ListRow key={s.key} title={`${i + 1}. ${t(`admin.start.${s.key}`)}`} sub={t(`admin.start.${s.key}Body`)} lead={<Lead icon={s.done ? "gotIt" : s.key === "farm" ? "addFarm" : s.key === "person" ? "addPerson" : "fields"} tone={s.done ? "success" : "info"} />} onPress={() => router.push(s.href)} />
        ))}
      </List>
    </View>
  );
}
