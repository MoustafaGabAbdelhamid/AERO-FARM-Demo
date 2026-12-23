// Admin dashboard: the admin manages the app for its users. Counts at a glance (farms,
// parcels, people, photos waiting; sensor boxes are hidden for now), quick actions, and the four
// management screens. No crop or sensor data here: that is for moderators and farm owners.
import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { colors, fonts, radius, space } from "@/constants/theme";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { adminRepo } from "./adminRepo";

export function AdminHomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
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
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colors.page }}
    >
      <ScrollView
        contentContainerStyle={{
          padding: space.lg,
          gap: space.md,
          paddingBottom: space.xxl,
        }}
        refreshControl={
          <RefreshControl refreshing={farms.isRefetching} onRefresh={refresh} />
        }
      >
        <AppText variant="title" accessibilityRole="header">
          {t("admin.dashboard.title")}
        </AppText>

        {/* Numbers at a glance; each tile opens its screen */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          <Tile
            icon="fields"
            value={n(farms.data?.length)}
            label={t("admin.dashboard.farms")}
            href="/admin/farms"
          />
          <Tile
            icon="fields"
            value={n(farms.data ? parcelCount : undefined)}
            label={t("admin.dashboard.parcels", { feddan: Math.round(feddan) })}
            href="/admin/farms"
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
            href="/admin/people"
          />
          <Tile
            icon="photo"
            value={n(waiting.data?.length)}
            label={t("admin.dashboard.photosWaiting")}
            attention={(waiting.data?.length ?? 0) > 0}
            href="/admin/photos"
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
            onPress={() => router.push("/admin/people")}
          />
          <Button
            label={t("admin.dashboard.addFarm")}
            icon="upload"
            kind="secondary"
            onPress={() => router.push("/admin/import")}
          />
        </View>

        {/* The management screens */}
        <AppText
          variant="section"
          accessibilityRole="header"
          style={{ marginTop: space.sm }}
        >
          {t("admin.dashboard.manage")}
        </AppText>
        <LinkCard
          icon="fields"
          title={t("admin.farms.title")}
          href="/admin/farms"
        />
        <LinkCard
          icon="people"
          title={t("admin.people.title")}
          href="/admin/people"
        />
        <LinkCard
          icon="photo"
          title={t("admin.photos.title")}
          href="/admin/photos"
          badge={waiting.data?.length}
        />
      </ScrollView>
    </SafeAreaView>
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

function LinkCard({
  icon,
  title,
  href,
  badge,
}: {
  icon: IconName;
  title: string;
  href: Href;
  badge?: number;
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        minHeight: 60,
        paddingHorizontal: space.md,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.pressed : colors.card,
      })}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 10,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.selectedTint,
        }}
      >
        <Icon name={icon} size={24} color={colors.brand} />
      </View>
      <AppText variant="bodyStrong" style={{ flex: 1 }}>
        {title}
      </AppText>
      {badge ? (
        <View
          style={{
            minWidth: 28,
            height: 28,
            borderRadius: 14,
            paddingHorizontal: 8,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.attention,
          }}
        >
          <AppText variant="bodyStrong" color={colors.onBrand}>
            {String(badge)}
          </AppText>
        </View>
      ) : null}
      <Icon name="forward" size={22} color={colors.textSecondary} />
    </Pressable>
  );
}
