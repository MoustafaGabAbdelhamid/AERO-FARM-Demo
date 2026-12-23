// Inspector farm screen: the farm's map with his parcels coloured by their report: blue needs a
// report, amber waiting for review, green approved, red rejected (redo). Parcels with no report
// asked are just an outline. Tap a coloured parcel to open its report; a parcel with
// several squares opens the one to do first, and the others are one tap away.
import { Stack, useRouter } from "expo-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { StateMessage } from "@/components/StateMessage";
import { colors, fonts, radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { groupFarms } from "@/features/moderator/farms";
import { shown } from "@/lib/names";
import { useMyRequests } from "./hooks";
import { REQUEST_STATUSES } from "./inspectionsRepo";
import { REQUEST_STYLE, requestForParcel } from "./requestStyle";

const MAP_HEIGHT = 420;

export function InspectorFarmScreen({ farmId, embedded = false }: { farmId: string; embedded?: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const fields = useFields();
  const requests = useMyRequests();
  const farm = useMemo(() => groupFarms(fields.data ?? []).find((f) => f.id === farmId), [fields.data, farmId]);

  const byParcel = useMemo(
    () => new Map((farm?.parcels ?? []).map((p) => [p.id, requestForParcel(requests.data ?? [], p.id)])),
    [farm, requests.data],
  );

  let body: React.ReactNode;
  if (fields.isPending || requests.isPending)
    body = <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, backgroundColor: colors.placeholder }} />;
  else if (fields.isError || requests.isError)
    body = (
      <StateMessage
        icon="offline"
        title={t("inspect.loadErrorTitle")}
        body={t("inspect.loadErrorBody")}
        actionLabel={t("common.retry")}
        onAction={() => {
          void fields.refetch();
          void requests.refetch();
        }}
      />
    );
  else if (!farm) body = <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;
  else {
    const counts = REQUEST_STATUSES.map((st) => ({ st, n: (requests.data ?? []).filter((r) => r.farmId === farm.id && r.status === st).length }));
    const none = [...byParcel.values()].filter((r) => !r).length;
    body = (
      <>
        {embedded ? (
          <AppText variant="title" accessibilityRole="header">
            {farm.name}
          </AppText>
        ) : null}
        <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
          <FarmMap
            parcels={farm.parcels.map((f) => {
              const r = byParcel.get(f.id);
              return {
                id: f.id,
                name: f.name,
                crop: f.crop,
                cropLabel: t(`crop.${f.crop}`),
                boundary: f.boundary,
                status: f.status.today,
                paint: r ? { solid: REQUEST_STYLE[r.status].solid, border: REQUEST_STYLE[r.status].border } : undefined,
                outlineOnly: !r,
                tappable: !!r,
              };
            })}
            onPressParcel={(id) => {
              const r = byParcel.get(id);
              if (r) router.push({ pathname: "/inspect/[id]", params: { id: r.id } });
            }}
          />
        </View>
        <AppText variant="caption">{t("inspect.mapHint")}</AppText>

        <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          {counts.map(({ st, n }) => (
            <View key={st} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: REQUEST_STYLE[st].solid }} />
              <AppText variant="body" style={{ flex: 1 }}>
                {t(`inspect.state.${st}`)}
              </AppText>
              <AppText variant="bodyStrong" style={{ fontFamily: fonts.semibold }}>
                {n}
              </AppText>
            </View>
          ))}
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 2, borderColor: colors.textSecondary }} />
            <AppText variant="body" style={{ flex: 1 }}>
              {t("inspect.state.none")}
            </AppText>
            <AppText variant="bodyStrong">{none}</AppText>
          </View>
        </View>
      </>
    );
  }

  const content = (
    <ScrollView
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1, paddingBottom: space.xxl }}
      refreshControl={
        <RefreshControl
          refreshing={fields.isRefetching || requests.isRefetching}
          onRefresh={() => {
            void fields.refetch();
            void requests.refetch();
          }}
        />
      }
    >
      {body}
    </ScrollView>
  );
  if (embedded)
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.page }}>
        {content}
      </SafeAreaView>
    );
  return (
    <>
      <Stack.Screen options={{ title: shown(farm?.name ?? "") }} />
      {content}
    </>
  );
}
