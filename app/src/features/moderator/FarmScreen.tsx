// Farm screen: the farm's map with its parcels coloured by condition, the total area and the crops.
// Moderators also get the crop tags and the week buttons (forecasts are theirs only); farm owners see
// only their own parcels. Under the map: the parcels as a list. Tap a parcel to open it.
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { CropIcon } from "@/components/CropIcon";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import type { Period } from "@/features/fields/types";
import { areaLabelValues } from "@/lib/geo";
import { shown } from "@/lib/names";
import { FarmMap } from "./components/FarmMap";
import { ParcelList } from "./components/ParcelList";
import { WeekButtons } from "./components/WeekButtons";
import { cropMix, feddan, groupFarms, type Farm } from "./farms";

const MAP_HEIGHT = 380;

/** embedded: shown as the farm owner's home (one farm), with its own title instead of a header. */
export function FarmScreen({ farmId, embedded = false }: { farmId: string; embedded?: boolean }) {
  const { t } = useTranslation();
  const { data: fields, isPending, isError, refetch, isRefetching } = useFields();
  const farm = useMemo(() => groupFarms(fields ?? []).find((f) => f.id === farmId), [fields, farmId]);

  let body: React.ReactNode;
  if (isPending) body = <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, backgroundColor: colors.placeholder }} />;
  else if (isError)
    body = (
      <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={refetch} />
    );
  else if (!farm) body = <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;
  else body = <FarmDetail farm={farm} embedded={embedded} />;

  const content = (
    <ScrollView
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1, paddingBottom: space.xxl }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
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

function FarmDetail({ farm, embedded }: { farm: Farm; embedded: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isOwner = useAuth().profile?.role === "farm_owner";
  const [period, setPeriod] = useState<Period>("today");
  const picture = farm.parcels.find((f) => f.updatedAt)?.updatedAt;
  const open = (id: string, focus?: "problem") =>
    router.push({ pathname: "/field/[id]", params: focus ? { id, focus } : { id } });

  return (
    <>
      {embedded ? (
        <AppText variant="title" accessibilityRole="header">
          {farm.name}
        </AppText>
      ) : null}
      {isOwner ? null : <WeekButtons value={period} onChange={setPeriod} pictureDate={picture} />}

      <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
        <FarmMap
          showLabels={!isOwner}
          parcels={farm.parcels.map((f) => ({
            id: f.id,
            name: f.name,
            crop: f.crop,
            cropLabel: t(`crop.${f.crop}`),
            boundary: f.boundary,
            status: f.status[period],
          }))}
          onPressParcel={(id) => open(id)}
        />
      </View>
      <AppText variant="caption">{t("farms.mapHint")}</AppText>

      <Facts farm={farm} />
      <ParcelList farmId={farm.id} parcels={farm.parcels} role={isOwner ? "farm_owner" : "moderator"} period={period} onOpen={open} />
    </>
  );
}

/** Total area and the crops grown, with how much of each. */
function Facts({ farm }: { farm: Farm }) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <Icon name="fields" size={22} color={colors.brand} />
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {t("farms.totalArea")}: {t("common.area", areaLabelValues(farm.areaHa))}
        </AppText>
      </View>
      <AppText variant="caption">{t("moderator.farmLine", { count: farm.parcels.length })}</AppText>
      <AppText variant="bodyStrong" style={{ marginTop: space.xs }}>
        {t("farms.crops")}
      </AppText>
      {cropMix(farm.parcels).map((c) => (
        <View key={c.crop} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <CropIcon crop={c.crop} size={20} />
          <AppText variant="body" style={{ flex: 1 }}>
            {t(`crop.${c.crop}`)}
          </AppText>
          <AppText variant="secondary">{t("farms.feddan", { n: feddan(c.areaHa) })}</AppText>
        </View>
      ))}
    </View>
  );
}
