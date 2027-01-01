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
import { Lead, List, ListRow } from "@/components/List";
import { fonts, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { useSuggestions } from "@/features/moderator/suggestionsRepo";
import { dayAndTime, shortDate } from "@/lib/dates";
import { useActivity, useChangeText } from "./activity";
import { AdminPage } from "./AdminPage";
import { adminRepo, managedPeople } from "./adminRepo";
import { useColors } from "@/lib/settings";

export function AdminHomeScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { profile } = useAuth();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const waiting = useQuery({ queryKey: ["inspections", "waiting"], queryFn: () => inspectionsRepo.list({ waitingOnly: true }) });
  const suggestions = useSuggestions();
  const suggested = (suggestions.data ?? []).filter((s) => s.state === "waiting").length;
  const changes = useActivity().data?.slice(0, 3) ?? [];
  const text = useChangeText();
  const warnings = useQuery({ queryKey: ["admin", "warnings"], queryFn: adminRepo.warnings }).data;
  const managed = people.data && managedPeople(people.data);
  const roles = managed && (["farm_owner", "inspector", "moderator"] as const).map((role) => t(`admin.dashboard.${role}`, { count: managed.filter((p) => p.role === role).length })).join(t("common.comma"));

  const openFarms = farms.data?.filter((f) => !f.archivedAt);
  const empty = !!openFarms && !!managed && (openFarms.length === 0 || managed.length === 0);

  return (
    <AdminPage
      over={profile?.full_name}
      title={waiting.isPending ? t("top.loading") : waiting.isError ? t("admin.dashboard.title") : t("top.admin.things", { count: waiting.data.length + suggested })}
      refreshing={farms.isRefetching}
      onRefresh={() => {
        void farms.refetch();
        void people.refetch();
        void waiting.refetch();
        void suggestions.refetch();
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
      {empty ? <FirstThree farm={!!openFarms?.length} person={!!managed?.length} /> : null}
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Tile icon="report" value={waiting.data?.length} label={t("admin.dashboard.toCheck")} attention={!!waiting.data?.length} href="/reports?part=check" />
          <Tile icon="note" value={suggestions.data && suggested} label={t("admin.reports.suggestions")} attention={suggested > 0} href="/reports?part=suggestions" />
        </View>
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Tile icon="fields" value={openFarms?.length} label={t("admin.dashboard.farms")} href="/farms" />
          <Tile icon="people" value={managed?.length} label={t("admin.dashboard.people")} sub={roles} href="/people" />
        </View>
      </View>

      <AppText variant="section" accessibilityRole="header">
        {t("admin.dashboard.quick")}
      </AppText>
      <ButtonRow>
        <Button label={t("admin.dashboard.addPerson")} icon="addPerson" kind="soft" onPress={() => router.push("/admin/person/new")} />
        <Button label={t("admin.dashboard.addFarm")} icon="addFarm" kind="soft" onPress={() => router.push("/admin/import")} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("admin.sensors.title")} icon="sensor" kind="soft" onPress={() => router.push("/admin/sensors")} />
      </ButtonRow>
      {changes.length > 0 ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <AppText variant="section" accessibilityRole="header">
              {t("activity.last")}
            </AppText>
            <Button label={t("activity.seeAll")} kind="quiet" small inline onPress={() => router.push("/admin/activity")} />
          </View>
          <List>
            {changes.map((c) => (
              <ListRow key={c.id} title={text(c)} sub={[c.who, ...c.about, dayAndTime(c.at, i18n.language)].filter(Boolean).join(" · ")} lead={<Lead icon={c.icon} tone={c.tone} />} />
            ))}
          </List>
        </>
      ) : null}
    </AdminPage>
  );
}

/** An empty system: what to do first, second and third. */
function FirstThree({ farm, person }: { farm: boolean; person: boolean }) {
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

function Tile({ icon, value, label, sub, href, attention = false }: { icon: IconName; value: number | undefined; label: string; sub?: string; href: Href; attention?: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const words = attention ? colors.warningText : colors.text;
  const number = value === undefined ? "…" : String(value);
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={[`${number} ${label}`, sub].filter(Boolean).join(". ")}
      style={({ pressed }) => ({
        flex: 1,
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
        {sub ? <AppText variant="caption">{sub}</AppText> : null}
      </View>
      <Icon name={icon} size={24} color={words} />
    </Pressable>
  );
}
