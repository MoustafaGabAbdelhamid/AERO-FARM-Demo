// Admin: the farms in the system (tap one to edit or delete it), and "Add a farm from a KML file".
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Appear, Skeleton } from "@/components/Motion";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space } from "@/constants/theme";
import { localName } from "@/lib/i18n";
import { AdminPage } from "./AdminPage";
import { adminRepo } from "./adminRepo";

export function FarmsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });

  return (
    <AdminPage
      over={t("tabs.farms")}
      title={farms.isPending ? t("top.loading") : farms.isError ? t("tabs.farms") : t("top.admin.farms", { count: farms.data.length })}
      refreshing={farms.isRefetching}
      onRefresh={() => void farms.refetch()}
    >
      <View style={{ flexDirection: "row" }}>
        <Button label={t("admin.farms.add")} icon="upload" onPress={() => router.push("/admin/import")} />
      </View>
      <AppText variant="secondary">{t("admin.farms.addHint")}</AppText>

      {farms.isPending ? (
        <Skeleton height={100} />
      ) : farms.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void farms.refetch()} />
      ) : (farms.data ?? []).length === 0 ? (
        <StateMessage icon="fields" title={t("admin.farms.emptyTitle")} body={t("admin.farms.emptyBody")} />
      ) : (
        farms.data!.map((f, i) => (
          <Appear key={f.id} index={i}>
            <Pressable
              onPress={() => router.push({ pathname: "/admin/farm", params: { id: f.id } })}
              accessibilityRole="button"
              accessibilityLabel={t("farms.open", { name: f.name })}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: space.md,
                padding: space.lg,
                borderRadius: radius.card,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: pressed ? colors.pressed : colors.card,
              })}
            >
              <View style={{ flex: 1 }}>
                <AppText variant="section">{f.name}</AppText>
                <AppText variant="secondary">
                  {localName(f.governorate, f.governorateAr)} · {t("admin.farms.parcels", { count: f.parcelCount })} ·{" "}
                  {t("admin.farms.feddan", { value: f.areaFeddan.toFixed(1) })}
                </AppText>
              </View>
              <Icon name="forward" size={20} color={colors.textSecondary} />
            </Pressable>
          </Appear>
        ))
      )}
    </AdminPage>
  );
}
