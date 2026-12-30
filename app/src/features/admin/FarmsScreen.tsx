// Admin: all farms. Tap one to look after it, or add a farm from a KML file.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { Table } from "@/components/Table";
import { shortDate } from "@/lib/dates";
import { localName } from "@/lib/i18n";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { AdminPage } from "./AdminPage";
import { adminRepo } from "./adminRepo";

export function FarmsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const open = (farms.data ?? []).filter((f) => !f.archivedAt);
  const archived = (farms.data ?? []).filter((f) => f.archivedAt);
  const parcels = open.reduce((sum, f) => sum + f.parcelCount, 0);
  const comma = i18n.language === "ar" ? "، " : ", ";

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
          <Table
            rows={open}
            keyOf={(f) => f.id}
            nameOf={(f) => shown(f.name)}
            onOpen={(f) => router.push({ pathname: "/admin/farm", params: { id: f.id } })}
            start={{ key: "name" }}
            columns={[
              { key: "name", title: t("table.farm"), width: 2, sort: (f) => shown(f.name), cell: (f) => <AppText variant="bodyStrong">{f.name}</AppText> },
              { key: "place", title: t("admin.import.governorate"), sort: (f) => localName(f.governorate, f.governorateAr), cell: (f) => localName(f.governorate, f.governorateAr) },
              { key: "parcels", title: t("admin.farm.parcels"), width: 0.7, sort: (f) => f.parcelCount, cell: (f) => f.parcelCount },
              { key: "area", title: t("table.area"), width: 0.9, sort: (f) => f.areaFeddan, cell: (f) => t("admin.farms.feddan", { value: f.areaFeddan.toFixed(1) }) },
              { key: "added", title: t("table.added"), width: 0.9, sort: (f) => f.createdAt, cell: (f) => shortDate(f.createdAt.slice(0, 10), 0, i18n.language) },
            ]}
          />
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
