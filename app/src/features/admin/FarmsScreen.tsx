// Admin: all farms. Tap one to look after it, or add a farm from a KML file.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { localName } from "@/lib/i18n";
import { AdminPage } from "./AdminPage";
import { adminRepo } from "./adminRepo";

export function FarmsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const parcels = (farms.data ?? []).reduce((sum, f) => sum + f.parcelCount, 0);
  const comma = i18n.language === "ar" ? "، " : ", ";

  return (
    <AdminPage
      over={t("tabs.farms")}
      title={
        farms.isPending ? t("top.loading") : farms.isError ? t("tabs.farms") : [t("top.admin.farms", { count: farms.data.length }), ...(parcels ? [t("admin.farms.parcels", { count: parcels })] : [])].join(comma)
      }
      refreshing={farms.isRefetching}
      onRefresh={() => void farms.refetch()}
    >
      {farms.isPending ? (
        <Skeleton height={200} />
      ) : farms.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void farms.refetch()} />
      ) : farms.data.length === 0 ? (
        <StateMessage icon="fields" title={t("admin.farms.emptyTitle")} body={t("admin.farms.emptyBody")} />
      ) : (
        <List>
          {farms.data.map((f) => (
            <ListRow
              key={f.id}
              title={f.name}
              sub={[localName(f.governorate, f.governorateAr), t("admin.farms.parcels", { count: f.parcelCount }), t("admin.farms.feddan", { value: f.areaFeddan.toFixed(1) })].join(" · ")}
              lead={<Lead icon="fields" />}
              onPress={() => router.push({ pathname: "/admin/farm", params: { id: f.id } })}
            />
          ))}
        </List>
      )}
      <ButtonRow>
        <Button label={t("admin.farms.add")} icon="add" onPress={() => router.push("/admin/import")} />
      </ButtonRow>
      <AppText variant="caption">{t("admin.farms.addHint")}</AppText>
    </AdminPage>
  );
}
