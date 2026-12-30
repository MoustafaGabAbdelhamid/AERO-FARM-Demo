// Admin dashboard: what waits for the admin first, then the numbers and quick actions. No crop results
// here: those are for moderators and farm owners.
import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { Banner } from "@/components/Label";
import { colors, fonts, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { shortDate } from "@/lib/dates";
import { AdminPage } from "./AdminPage";
import { adminRepo } from "./adminRepo";

export function AdminHomeScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { profile } = useAuth();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const waiting = useQuery({ queryKey: ["inspections", "waiting"], queryFn: () => inspectionsRepo.list({ waitingOnly: true }) });
  const warnings = useQuery({ queryKey: ["admin", "warnings"], queryFn: adminRepo.warnings }).data;
  // The people the admin manages: the admin account itself isn't counted, nor who is switched off.
  const managed = people.data?.filter((p) => p.role !== "admin" && p.isActive);

  return (
    <AdminPage
      over={profile?.full_name}
      title={waiting.isPending ? t("top.loading") : waiting.isError ? t("admin.dashboard.title") : t("top.admin.reports", { count: waiting.data.length })}
      refreshing={farms.isRefetching}
      onRefresh={() => {
        void farms.refetch();
        void people.refetch();
        void waiting.refetch();
      }}
    >
      {warnings?.backup.missing ? (
        <Banner tone="danger" title={t("warn.backup")} body={warnings.backup.last ? t("warn.backupLast", { date: shortDate(warnings.backup.last.slice(0, 10), 0, i18n.language) }) : t("warn.backupNever")} />
      ) : null}
      {warnings?.farmsWithoutPictures.map((f) => (
        <Banner key={f.id} tone="warning" title={t("warn.pictures", { name: f.name })} body={t("warn.picturesBody")}>
          <Button label={t("warn.openFarm")} kind="secondary" small inline onPress={() => router.push({ pathname: "/admin/farm", params: { id: f.id } })} />
        </Banner>
      ))}
      <View style={{ gap: space.md }}>
        <Tile icon="report" value={waiting.data?.length} label={t("admin.dashboard.toCheck")} attention={!!waiting.data?.length} href="/reports" />
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Tile icon="fields" value={farms.data?.filter((f) => !f.archivedAt).length} label={t("admin.dashboard.farms")} href="/farms" />
          <Tile icon="people" value={managed?.length} label={t("admin.dashboard.people")} href="/people" />
        </View>
      </View>

      <AppText variant="section" accessibilityRole="header">
        {t("admin.dashboard.quick")}
      </AppText>
      <ButtonRow>
        <Button label={t("admin.dashboard.addPerson")} icon="addPerson" kind="soft" onPress={() => router.push("/admin/person/new")} />
        <Button label={t("admin.dashboard.addFarm")} icon="addFarm" kind="soft" onPress={() => router.push("/admin/import")} />
      </ButtonRow>
    </AdminPage>
  );
}

function Tile({ icon, value, label, href, attention = false }: { icon: IconName; value: number | undefined; label: string; href: Href; attention?: boolean }) {
  const router = useRouter();
  const words = attention ? colors.warningText : colors.text;
  const number = value === undefined ? "…" : String(value);
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={`${number} ${label}`}
      style={({ pressed }) => ({
        ...(attention ? null : { flex: 1 }),
        flexDirection: "row",
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: attention ? colors.warningTint : colors.border,
        backgroundColor: attention ? colors.warningTint : pressed ? colors.pressed : colors.card,
        opacity: attention && pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <AppText color={words} style={{ fontFamily: fonts.semibold, fontSize: 30 }}>
          {number}
        </AppText>
        <AppText variant="secondary" color={words} style={{ fontFamily: fonts.semibold }}>
          {label}
        </AppText>
      </View>
      <Icon name={icon} size={24} color={words} />
    </Pressable>
  );
}
