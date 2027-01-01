// Admin: all farms. Tap one to look after it, or add a farm from a KML file.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { FarmsMap } from "@/components/FarmsMap";
import { Tag } from "@/components/Label";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { Table } from "@/components/Table";
import { radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { shortDate } from "@/lib/dates";
import { localName } from "@/lib/i18n";
import { shown } from "@/lib/names";
import { useColors } from "@/lib/settings";
import { useWide } from "@/lib/useWide";
import { AdminPage } from "./AdminPage";
import { adminRepo, type FarmRow } from "./adminRepo";
import { unfollowed } from "./attention";

export function FarmsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const open = (farms.data ?? []).filter((f) => !f.archivedAt);
  const archived = (farms.data ?? []).filter((f) => f.archivedAt);
  const parcels = open.reduce((sum, f) => sum + f.parcelCount, 0);
  const comma = i18n.language === "ar" ? "، " : ", ";
  const missing = useMissing(wide);

  return (
    <AdminPage
      over={t("tabs.farms")}
      title={
        farms.isPending ? t("top.loading") : farms.isError ? t("tabs.farms") : [t("top.admin.farms", { count: open.length }), ...(parcels ? [t("admin.farms.parcels", { count: parcels })] : [])].join(comma)
      }
      refreshing={farms.isRefetching}
      onRefresh={() => void farms.refetch()}
      wideActions={<Button label={t("admin.farms.add")} icon="add" small inline onPress={() => router.push("/admin/import")} />}
    >
      {farms.isPending ? (
        <Skeleton height={200} />
      ) : farms.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void farms.refetch()} />
      ) : open.length === 0 ? (
        <StateMessage icon="fields" title={t("admin.farms.emptyTitle")} body={t("admin.farms.emptyBody")} />
      ) : (
        wide ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: space.lg }}>
          <View style={{ flexGrow: 3, flexBasis: 620, minWidth: 0 }}>
          <Table
            rows={open}
            keyOf={(f) => f.id}
            nameOf={(f) => shown(f.name)}
            onOpen={(f) => router.push({ pathname: "/admin/farm", params: { id: f.id } })}
            start={{ key: "name" }}
            columns={[
              { key: "name", title: t("table.farm"), width: 1.6, sort: (f) => shown(f.name), cell: (f) => <AppText variant="bodyStrong">{f.name}</AppText> },
              { key: "place", title: t("admin.import.governorate"), sort: (f) => localName(f.governorate, f.governorateAr), cell: (f) => localName(f.governorate, f.governorateAr) },
              { key: "parcels", title: t("admin.farm.parcels"), width: 0.7, sort: (f) => f.parcelCount, cell: (f) => f.parcelCount },
              { key: "area", title: t("table.area"), width: 0.9, sort: (f) => f.areaFeddan, cell: (f) => t("admin.farms.feddan", { value: f.areaFeddan.toFixed(1) }) },
              {
                key: "missing",
                title: t("table.missing"),
                width: 1.6,
                sort: (f) => -(missing(f.id).owner + missing(f.id).moderator),
                cell: (f) => {
                  const { owner, moderator } = missing(f.id);
                  return (
                    <View style={{ gap: 4, alignItems: "flex-start" }}>
                      {owner ? <Tag text={t("admin.farms.noOwner", { count: owner })} tone="warning" /> : null}
                      {moderator ? <Tag text={t("admin.farms.noModerator", { count: moderator })} tone="warning" /> : null}
                    </View>
                  );
                },
              },
              { key: "added", title: t("table.added"), width: 0.9, sort: (f) => f.createdAt, cell: (f) => shortDate(f.createdAt.slice(0, 10), 0, i18n.language) },
            ]}
          />
          </View>
          <View style={{ flexGrow: 2, flexBasis: 340, minWidth: 0 }}>
            <Where farms={open} />
          </View>
          </View>
        ) : (
        <List>
          {open.map((f) => (
            <ListRow
              key={f.id}
              title={f.name}
              sub={[localName(f.governorate, f.governorateAr), t("admin.farms.parcels", { count: f.parcelCount }), t("admin.farms.feddan", { value: f.areaFeddan.toFixed(1) })].join(" · ")}
              lead={<Lead icon="fields" />}
              onPress={() => router.push({ pathname: "/admin/farm", params: { id: f.id } })}
            />
          ))}
        </List>
        )
      )}
      {wide ? null : (
        <ButtonRow>
          <Button label={t("admin.farms.add")} icon="add" onPress={() => router.push("/admin/import")} />
        </ButtonRow>
      )}
      <AppText variant="caption">{t("admin.farms.addHint")}</AppText>
      {archived.length > 0 ? (
        <>
          <AppText variant="section" accessibilityRole="header">
            {t("admin.archive.list")}
          </AppText>
          <List>
            {archived.map((f) => (
              <ListRow
                key={f.id}
                title={f.name}
                sub={t("admin.archive.since", { date: shortDate(f.archivedAt!.slice(0, 10), 0, i18n.language) })}
                lead={<Lead icon="archive" tone="plain" />}
                onPress={() => router.push({ pathname: "/admin/farm", params: { id: f.id } })}
              />
            ))}
          </List>
        </>
      ) : null}
    </AdminPage>
  );
}

/** How many parcels of a farm nobody owns, and how many no moderator follows. Only a computer shows it. */
function useMissing(wide: boolean) {
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people, enabled: wide }).data;
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels, enabled: wide }).data;
  const access = useQuery({ queryKey: ["admin", "access"], queryFn: adminRepo.everyAccess, enabled: wide }).data;
  const alone = (role: "farm_owner" | "moderator") => (people && parcels && access ? unfollowed(parcels, access, people, role) : []);
  const [owners, moderators] = [alone("farm_owner"), alone("moderator")];
  return (farm: string) => ({ owner: owners.filter((p) => p.farmId === farm).length, moderator: moderators.filter((p) => p.farmId === farm).length });
}

/** The farms on one map, with how many parcels each has. No crop results: those aren't the admin's. */
function Where({ farms }: { farms: FarmRow[] }) {
  const { t } = useTranslation();
  const colors = useColors();
  const router = useRouter();
  const fields = useFields().data;
  const onMap = farms.map((farm) => ({
    id: farm.id,
    name: farm.name,
    parcels: (fields ?? []).filter((f) => f.farmId === farm.id).map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: "noData" as const, outlineOnly: true })),
    count: farm.parcelCount,
    calm: true,
    says: `${shown(farm.name)}${t("common.comma")}${t("admin.farms.parcels", { count: farm.parcelCount })}`,
  }));
  return (
    <View role="region" aria-label={t("admin.farms.where")} style={{ borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      <AppText variant="section" accessibilityRole="header" style={{ padding: space.lg }}>
        {t("admin.farms.where")}
      </AppText>
      <View style={{ height: 420 }}>{fields ? <FarmsMap farms={onMap} onOpenParcel={(id) => router.push({ pathname: "/admin/parcel", params: { id } })} /> : <Skeleton height={420} />}</View>
    </View>
  );
}
