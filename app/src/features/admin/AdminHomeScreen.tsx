// Admin dashboard: the admin manages the app for its users. Counts at a glance (farms,
// parcels, people, reports waiting; sensor boxes are hidden for now) and quick actions. No crop or sensor data here: that is for moderators and farm owners.
import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { colors, fonts, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { AdminPage } from "./AdminPage";
import { adminRepo } from "./adminRepo";

export function AdminHomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { profile } = useAuth();
  const farms = useQuery({
    queryKey: ["admin", "farms"],
    queryFn: adminRepo.farms,
  });
  const people = useQuery({
    queryKey: ["admin", "people"],
    queryFn: adminRepo.people,
  });
  const waiting = useQuery({
    queryKey: ["inspections", "waiting"],
    queryFn: () => inspectionsRepo.list({ waitingOnly: true }),
  });

  const refresh = () => {
    void farms.refetch();
    void people.refetch();
    void waiting.refetch();
  };

  const parcelCount = (farms.data ?? []).reduce((s, f) => s + f.parcelCount, 0);
  const feddan = (farms.data ?? []).reduce((s, f) => s + f.areaFeddan, 0);
  // The people the admin manages: the admin account itself isn't counted.
  const managed = (people.data ?? []).filter((p) => p.role !== "admin");
  const offPeople = managed.filter((p) => !p.isActive).length;
  const byRole = (role: string) =>
    (people.data ?? []).filter((p) => p.role === role && p.isActive).length;
  const n = (v: number | undefined) => (v === undefined ? "…" : String(v));

  return (
    <AdminPage
      over={profile?.full_name}
      title={waiting.isPending ? t("top.loading") : waiting.isError ? t("admin.dashboard.title") : t("top.admin.reports", { count: waiting.data.length })}
      refreshing={farms.isRefetching}
      onRefresh={refresh}
    >
        {/* Numbers at a glance; each tile opens its screen */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          <Tile
            icon="fields"
            value={n(farms.data?.length)}
            label={t("admin.dashboard.farms")}
            href="/farms"
          />
          <Tile
            icon="fields"
            value={n(farms.data ? parcelCount : undefined)}
            label={t("admin.dashboard.parcels", { feddan: Math.round(feddan) })}
            href="/farms"
          />
          <Tile
            icon="people"
            value={n(people.data ? managed.length - offPeople : undefined)}
            label={t("admin.dashboard.people")}
            line={
              people.data
                ? t("admin.dashboard.roles", {
                    f: byRole("farm_owner"),
                    m: byRole("moderator"),
                    i: byRole("inspector"),
                  })
                : undefined
            }
            href="/people"
          />
          <Tile
            icon="photo"
            value={n(waiting.data?.length)}
            label={t("admin.dashboard.photosWaiting")}
            attention={(waiting.data?.length ?? 0) > 0}
            href="/reports"
          />
        </View>

        {/* Quick actions */}
        <AppText
          variant="section"
          accessibilityRole="header"
          style={{ marginTop: space.sm }}
        >
          {t("admin.dashboard.quick")}
        </AppText>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button
            label={t("admin.dashboard.addPerson")}
            icon="addPerson"
            onPress={() => router.push("/people")}
          />
          <Button
            label={t("admin.dashboard.addFarm")}
            icon="upload"
            kind="secondary"
            onPress={() => router.push("/admin/import")}
          />
        </View>

    </AdminPage>
  );
}

function Tile({
  icon,
  value,
  label,
  line,
  href,
  attention = false,
}: {
  icon: IconName;
  value: string;
  label: string;
  line?: string;
  href: Href;
  attention?: boolean;
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={`${value} ${label}`}
      style={({ pressed }) => ({
        flexBasis: "47%",
        flexGrow: 1,
        gap: 2,
        padding: space.md,
        borderRadius: radius.card,
        borderWidth: attention ? 2 : 1,
        borderColor: attention ? colors.attention : colors.border,
        backgroundColor: pressed ? colors.pressed : colors.card,
      })}
    >
      <Icon
        name={icon}
        size={22}
        color={attention ? colors.attention : colors.brand}
      />
      <AppText
        style={{
          fontFamily: fonts.semibold,
          fontSize: 30,
          lineHeight: 38,
          color: attention ? colors.attention : colors.text,
        }}
      >
        {value}
      </AppText>
      <AppText variant="secondary">{label}</AppText>
      {line ? <AppText variant="caption">{line}</AppText> : null}
    </Pressable>
  );
}
