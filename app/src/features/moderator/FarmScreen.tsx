// A farm for moderators: its map in the colours of now, next week or in 2 weeks (forecasts are theirs
// only), and its parcels in a panel under it, the worst first. Tap a parcel to open it.
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { CloudsTag } from "@/components/CloudsTag";
import { ChoiceChips, Segments } from "@/components/Form";
import { Banner, Tag } from "@/components/Label";
import { List, ListRow } from "@/components/List";
import { MapButton, MapPanel, usePanelInset } from "@/components/MapParts";
import { LoadingScreen } from "@/components/Motion";
import { MOST_WITH_SQUARES, ParcelPicture } from "@/components/ParcelPicture";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, SEVERITY } from "@/constants/labels";
import { space } from "@/constants/theme";
import { PictureDate } from "@/features/fields/components/PictureDate";
import { useFields } from "@/features/fields/hooks";
import { PERIOD_OFFSET_DAYS, PERIODS, type Period } from "@/features/fields/types";
import { isPast, shortDate } from "@/lib/dates";
import { useWide } from "@/lib/useWide";
import { FarmMap } from "./components/FarmMap";
import { TrialNote } from "./components/TrialNote";
import { badParcels, feddan, groupFarms, newestPicture, type Farm } from "./farms";
import { WideFarm } from "./WideFarm";
import { useColors } from "@/lib/settings";

export function FarmScreen({ farmId }: { farmId: string }) {
  const { t } = useTranslation();
  const { data: fields, isPending, isError, refetch } = useFields();
  const farm = useMemo(() => groupFarms(fields ?? []).find((f) => f.id === farmId), [fields, farmId]);
  if (isPending) return <LoadingScreen map />;
  if (isError)
    return <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />;
  if (!farm) return <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;
  return <FarmDetail farm={farm} />;
}

function FarmDetail({ farm }: { farm: Farm }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { onLayout, inset, endInset } = usePanelInset();
  const [period, setPeriod] = useState<Period>("today");
  const wide = useWide();
  const [onlyBad, setOnlyBad] = useState<"all" | "bad" | "worse">("all");
  const picture = newestPicture(farm.parcels);
  const bad = badParcels(farm.parcels, "today");
  const worse = farm.parcels.filter((p) => p.worse);
  const listed = [...(period !== "today" || onlyBad === "all" ? farm.parcels : onlyBad === "bad" ? bad : worse)].sort((a, b) => SEVERITY[b.status[period]] - SEVERITY[a.status[period]]);
  const open = (id: string) => router.push({ pathname: "/field/[id]", params: { id } });
  if (wide) return <WideFarm farm={farm} listed={listed} period={period} onPeriod={setPeriod} filter={onlyBad} onFilter={setOnlyBad} bad={bad.length} worse={worse.length} picture={picture} onOpen={open} />;

  return (
    <View onLayout={onLayout} style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ headerShown: false }} />
      <FarmMap
        farmId={farm.id}
        parcels={farm.parcels.map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: f.status[period] }))}
        onPressParcel={open}
        bottomInset={inset}
        endInset={endInset}
      />
      <MapButton icon="back" label={t("common.goBack")} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />

      <MapPanel>
        <View style={{ gap: 2 }}>
          <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
            {farm.name}
          </AppText>
          {!picture ? (
            <AppText variant="caption">{t("moderator.noPicture")}</AppText>
          ) : period === "today" ? (
            <PictureDate day={picture} />
          ) : (
            <AppText variant="caption" accessibilityLiveRegion="polite">
              {t("moderator.forecastFor", { date: shortDate(picture, PERIOD_OFFSET_DAYS[period], i18n.language), picture: shortDate(picture, 0, i18n.language) })}
            </AppText>
          )}
        </View>

        {picture ? <Segments value={period} onChange={setPeriod} choices={PERIODS.map((p) => ({ value: p, label: t(`moderator.period.${p}`) }))} /> : null}
        {picture && isPast(picture, PERIOD_OFFSET_DAYS[period]) && period !== "today" ? <Banner tone="warning" icon="oldData" title={t("moderator.passed")} body={t("moderator.passedBody")} /> : null}
        {period === "today" && bad.length + worse.length > 0 ? (
          <ChoiceChips
            value={onlyBad}
            onChange={setOnlyBad}
            choices={[
              { value: "all" as const, label: t("moderator.showAll", { n: farm.parcels.length }) },
              ...(bad.length > 0 ? [{ value: "bad" as const, label: t("moderator.showBad", { n: bad.length }) }] : []),
              ...(worse.length > 0 ? [{ value: "worse" as const, label: t("moderator.showWorse", { n: worse.length }) }] : []),
            ]}
          />
        ) : null}

        <List>
          {listed.map((f) => (
            <ListRow
              key={f.id}
              title={f.name}
              sub={`${t(`crop.${f.crop}`)} · ${t("farms.feddan", { n: feddan(f.areaHa) })}`}
              lead={<ParcelPicture field={f} period={period} withSquares={farm.parcels.length <= MOST_WITH_SQUARES} />}
              labels={
                <>
                  <StatusChip status={f.status[period]} size="sm" />
                  {period === "today" && f.worse ? <Tag tone="danger" icon="less" text={t("moderator.worse")} /> : null}
                  {period === "today" ? <CloudsTag clouds={f.clouds} /> : null}
                  {period !== "today" && needsAttention(f.status[period]) && !needsAttention(f.status.today) && f.status.today !== "noData" ? (
                    <Tag tone="warning" text={t("moderator.nowHealthy")} />
                  ) : null}
                </>
              }
              onPress={() => open(f.id)}
            />
          ))}
        </List>
        <TrialNote parcels={farm.parcels} />
        <View style={{ height: space.sm }} />
      </MapPanel>
    </View>
  );
}
