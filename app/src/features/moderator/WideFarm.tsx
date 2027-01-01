// A farm for moderators on a computer: its parcels in a table that can be sorted, and the map beside it.
// A click on a row shows the parcel on the map; its name opens it.
import { Stack } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { CloudsTag } from "@/components/CloudsTag";
import { CropLabel } from "@/components/CropIcon";
import { ChoiceChips, Segments } from "@/components/Form";
import { Tag } from "@/components/Label";
import { MOST_WITH_SQUARES, ParcelPicture } from "@/components/ParcelPicture";
import { StatusChip } from "@/components/StatusChip";
import { Table } from "@/components/Table";
import { SEVERITY } from "@/constants/labels";
import { fonts, radius, space } from "@/constants/theme";
import { PictureDate } from "@/features/fields/components/PictureDate";
import { PERIOD_OFFSET_DAYS, PERIODS, type Field, type Period } from "@/features/fields/types";
import { shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { onEnter } from "@/lib/onEnter";
import { FarmMap } from "./components/FarmMap";
import { TrialNote } from "./components/TrialNote";
import { feddan, type Farm } from "./farms";
import { ExportButton } from "./ExportButton";
import { useColors } from "@/lib/settings";

export type Filter = "all" | "bad" | "worse";
type Props = { farm: Farm; listed: Field[]; period: Period; onPeriod: (p: Period) => void; filter: Filter; onFilter: (f: Filter) => void; bad: number; worse: number; picture?: string; onOpen: (id: string) => void };

export function WideFarm({ farm, listed, period, onPeriod, filter, onFilter, bad, worse, picture, onOpen }: Props) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const [chosen, setChosen] = useState<string>();
  const now = period === "today";
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(farm.name), headerShown: true }} />
      <ScrollView style={{ flex: 7 }} contentContainerStyle={{ padding: space.xl, gap: space.lg }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md }}>
          <View style={{ flexGrow: 1 }}>
            <AppText variant="title" accessibilityRole="header">
              {t("top.moderator.bad", { count: bad })}
            </AppText>
            <AppText variant="secondary">
              {[t("moderator.farmLine", { count: farm.parcels.length }), t("farms.feddan", { n: feddan(farm.parcels.reduce((sum, f) => sum + f.areaHa, 0)) })].join(t("common.comma"))}
            </AppText>
            {!picture ? (
              <AppText variant="caption">{t("moderator.noPicture")}</AppText>
            ) : now ? (
              <PictureDate day={picture} />
            ) : (
              <AppText variant="caption">{t("moderator.forecastFor", { date: shortDate(picture, PERIOD_OFFSET_DAYS[period], i18n.language), picture: shortDate(picture, 0, i18n.language) })}</AppText>
            )}
          </View>
          <ExportButton file={farm.name} parcels={farm.parcels} />
        </View>
        {now && bad + worse > 0 ? (
          <ChoiceChips
            value={filter}
            onChange={onFilter}
            choices={[
              { value: "all" as const, label: t("moderator.showAll", { n: farm.parcels.length }) },
              ...(bad > 0 ? [{ value: "bad" as const, label: t("moderator.showBad", { n: bad }) }] : []),
              ...(worse > 0 ? [{ value: "worse" as const, label: t("moderator.showWorse", { n: worse }) }] : []),
            ]}
          />
        ) : null}
        <Table
          rows={listed}
          keyOf={(f) => f.id}
          nameOf={(f) => shown(f.name)}
          selected={chosen}
          onOpen={(f) => setChosen(f.id)}
          columns={[
            {
              key: "name",
              title: t("table.parcel"),
              width: 1.5,
              sort: (f) => shown(f.name),
              cell: (f) => (
                <Pressable role="link" onPress={() => onOpen(f.id)} {...onEnter(() => onOpen(f.id))} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <ParcelPicture field={f} size={44} period={period} withSquares={farm.parcels.length <= MOST_WITH_SQUARES} />
                  <AppText variant="bodyStrong" color={colors.brand} style={{ flexShrink: 1 }}>
                    {f.name}
                  </AppText>
                </Pressable>
              ),
            },
            {
              key: "state",
              title: t("table.state"),
              width: 1.6,
              sort: (f) => -SEVERITY[f.status[period]],
              cell: (f) => (
                <View style={{ gap: 4 }}>
                  <StatusChip status={f.status[period]} size="sm" />
                  {now && f.worse ? <Tag tone="danger" icon="less" text={t("moderator.worse")} /> : null}
                  {now ? <CloudsTag clouds={f.clouds} /> : null}
                </View>
              ),
            },
            { key: "score", title: t("table.score"), width: 0.6, sort: (f) => f.health?.score ?? 101, cell: (f) => <AppText variant="bodyStrong">{now && f.health ? Math.round(f.health.score) : "–"}</AppText> },
            { key: "crop", title: t("table.crop"), sort: (f) => t(`crop.${f.crop}`), cell: (f) => <CropLabel crop={f.crop} label={t(`crop.${f.crop}`)} /> },
            { key: "area", title: t("table.area"), width: 0.8, sort: (f) => f.areaHa, cell: (f) => t("farms.feddan", { n: feddan(f.areaHa) }) },
          ]}
        />
        <AppText variant="caption">{t("moderator.tableHint")}</AppText>
        <TrialNote parcels={farm.parcels} />
      </ScrollView>
      <View style={{ flex: 4, padding: space.xl, paddingStart: 0, gap: space.md }}>
        {picture ? <Segments value={period} onChange={onPeriod} choices={PERIODS.map((p) => ({ value: p, label: t(`moderator.period.${p}`) }))} /> : null}
        <View style={{ flex: 1, minHeight: 320, borderRadius: radius.card, overflow: "hidden" }}>
          <FarmMap farmId={farm.id} parcels={farm.parcels.map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: f.status[period] }))} selected={chosen} onPressParcel={setChosen} />
        </View>
        {chosen ? (
          <Pressable role="link" onPress={() => onOpen(chosen)} {...onEnter(() => onOpen(chosen))} style={{ minHeight: 44, justifyContent: "center" }}>
            <AppText variant="bodyStrong" color={colors.brand} style={{ fontFamily: fonts.semibold }}>
              {t("moderator.openParcel", { name: shown(farm.parcels.find((p) => p.id === chosen)?.name ?? "") })}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
