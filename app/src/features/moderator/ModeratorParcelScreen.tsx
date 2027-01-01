// A parcel for moderators, with everything known: its 10 m squares on the map, its state, what comes
// next (forecasts are for moderators only) and the measures. A tap on a square shows its own measures.
// ?week=<run id>: the parcel as it was in an earlier week, without forecasts.
import type BottomSheet from "@gorhom/bottom-sheet";
import { Stack, useRouter } from "expo-router";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { CloudsTag } from "@/components/CloudsTag";
import { CropLabel } from "@/components/CropIcon";
import { Icon } from "@/components/Icon";
import { Card } from "@/components/List";
import { Banner, Tag } from "@/components/Label";
import { MapButton, MapNote, MapPanel, usePanelInset } from "@/components/MapParts";
import { LoadingScreen } from "@/components/Motion";
import { StateLegend } from "@/components/StateLegend";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, stateOf, type Status } from "@/constants/labels";
import { fonts, radius, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { CAUSE_ICON } from "@/features/fields/advice";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { PictureDate } from "@/features/fields/components/PictureDate";
import { useField, useFieldHistory, useFieldSquares } from "@/features/fields/hooks";
import { PERIOD_OFFSET_DAYS, PERIODS, type Cause, type Field, type FieldSquare, type Health, type Period } from "@/features/fields/types";
import { SensorDetails } from "@/features/sensors/SensorCard";
import { isPast, shortDate } from "@/lib/dates";
import { MeasureBars } from "./components/MeasureBars";
import { OwnersAndReports } from "./components/OwnersAndReports";
import { TrialNote } from "./components/TrialNote";
import { feddan } from "./farms";
import { dayOf } from "./scoreTrend";
import { useWide } from "@/lib/useWide";
import { shown } from "@/lib/names";
import { useColors, useLooks } from "@/lib/settings";
import { useTapHint } from "@/lib/tapHint";

const NO_SQUARES: FieldSquare[] = [];

export function ModeratorParcelScreen({ id, week }: { id: string; week?: string }) {
  const { t } = useTranslation();
  const { data: field, isPending, isError, refetch } = useField(id);
  if (isPending) return <LoadingScreen map />;
  if (isError)
    return <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />;
  if (!field) return <StateMessage icon="notFound" title="" body={t("field.notFound")} />;
  return <ParcelDetail key={week ?? "now"} field={field} runId={week} />;
}

function ParcelDetail({ field, runId }: { field: Field; runId?: string }) {
  const colors = useColors();
  const wide = useWide();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const panel = useRef<ComponentRef<typeof BottomSheet>>(null);
  const { onLayout, inset, endInset } = usePanelInset();
  const [period, setPeriod] = useState<Period>("today");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const { hint, tapped } = useTapHint("square");
  const { data: squares = NO_SQUARES, isError: squaresFailed, refetch: loadSquares } = useFieldSquares(field.id, runId);
  const { data: history } = useFieldHistory(field.id);
  const isModerator = useAuth().profile?.role === "moderator";
  const past = !!runId;
  const week = past ? history?.find((w) => w.runId === runId) : undefined;

  const status = past ? (week?.status ?? "noData") : field.status[period];
  const cause = needsAttention(status) ? (past ? week?.problem : field.problems[period]) : undefined;
  const shownSquares = useMemo(() => squares.map((sq) => ({ ...sq, status: sq.byPeriod[period] })), [squares, period]);
  const selected = shownSquares.find((sq) => sq.key === selectedKey) ?? null;
  const bad = shownSquares.filter((sq) => needsAttention(sq.status)).length;
  // The measures belong to the picture: an earlier week's are the average of its squares.
  const health = past ? averageHealth(squares, week?.score) : period === "today" ? field.health : undefined;

  const choose = (sq: FieldSquare | null) => {
    setSelectedKey(sq?.key ?? null);
    if (!sq) return;
    tapped();
    panel.current?.snapToIndex(1);
  };
  const pastBanner = past ? (
    <Banner tone="info" icon="history" title={t("moderator.pastTitle", { date: week ? shortDate(dayOf(week), 0, i18n.language) : "" })} body={t("moderator.pastNote")}>
      <Button label={t("moderator.backToNow")} kind="secondary" small inline onPress={() => router.replace({ pathname: "/field/[id]", params: { id: field.id } })} />
    </Banner>
  ) : null;
  const about = (
    <View style={{ gap: space.sm }}>
      <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
        {field.name}
      </AppText>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
        <StatusChip status={status} />
        {past ? null : <CloudsTag clouds={field.clouds} />}
        {cause ? <Tag tone={status === "critical" ? "danger" : "warning"} icon={CAUSE_ICON[cause]} text={t(`problem.${cause}`)} /> : null}
      </View>
      <CropLabel crop={field.crop} label={`${t(`crop.${field.crop}`)} · ${t("farms.feddan", { n: feddan(field.areaHa) })} · ${field.farmName}`} />
      {past ? null : <PictureDate day={field.updatedAt} />}
      {squaresFailed ? (
        <Banner tone="warning" icon="offline" title={t("owner.squaresFailed")} body={t("owner.squaresFailedBody")}>
          <Button label={t("common.retry")} kind="secondary" small inline onPress={() => void loadSquares()} />
        </Banner>
      ) : null}
      {bad > 0 ? (
        <AppText variant="secondary" color={colors.text} style={{ fontFamily: fonts.semibold }}>
          {t("moderator.squaresBad", { count: bad, all: shownSquares.length })}
        </AppText>
      ) : null}
    </View>
  );
  const actions = past ? null : (
    <ButtonRow>
      {isModerator && squares.length > 0 ? <Button label={t("suggest.title")} icon="report" inline={wide} onPress={() => router.push({ pathname: "/suggest", params: { id: field.id } })} /> : null}
      <Button label={t("moderator.historyButton")} icon="history" kind="secondary" inline={wide} onPress={() => router.push({ pathname: "/history", params: { id: field.id } })} />
    </ButtonRow>
  );
  const next =
    past || !field.updatedAt ? null : (
      <Part title={t("moderator.next")}>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: space.sm }}>
          {PERIODS.map((p) => (
            <NextCard key={p} period={p} status={field.status[p]} date={shortDate(field.updatedAt, PERIOD_OFFSET_DAYS[p], i18n.language)} passed={p !== "today" && isPast(field.updatedAt, PERIOD_OFFSET_DAYS[p])} on={p === period} onPress={() => setPeriod(p)} />
          ))}
        </View>
      </Part>
    );
  const measures = health ? (
    <Part title={t("moderator.numbers")}>
      <MeasureBars health={health} status={status} />
    </Part>
  ) : null;
  const rest = past ? null : (
    <>
      <SensorDetails parcelId={field.id} />
      <OwnersAndReports parcelId={field.id} />
    </>
  );
  const square = selected ? <SquarePart square={selected} past={past} onClose={() => setSelectedKey(null)} /> : null;
  const map = <FieldMap field={field} squares={shownSquares} selected={selected} onSelect={choose} bottomInset={wide ? 0 : inset} endInset={wide ? 0 : endInset} />;
  const mapHint = hint && squares.length > 0 ? <MapNote icon="tapHint" text={t("moderator.tapHint")} bottom={wide ? 0 : inset} end={wide ? 0 : endInset} /> : null;

  // A computer: the name and what to do on top, the map on the left, and the facts in cards beside it.
  // The bar on top has the name of the page and the way back.
  if (wide)
    return (
      <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={{ width: "100%", maxWidth: 1240, padding: space.xxl, gap: space.xl }}>
        <Stack.Screen options={{ headerShown: true, title: shown(field.name) }} />
        {pastBanner}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: space.lg }}>
          <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 260 }}>{about}</View>
          {actions}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: space.lg }}>
          <View style={{ flexGrow: 3, flexBasis: 520, minWidth: 0 }}>
            <Card>
              <View style={{ height: 520, borderRadius: radius.card, overflow: "hidden" }}>
                {map}
                {mapHint}
              </View>
              {squares.length > 0 ? <StateLegend /> : null}
            </Card>
          </View>
          <View style={{ flexGrow: 2, flexBasis: 340, minWidth: 0, gap: space.lg }}>
            {square ? (
              <Card>{square}</Card>
            ) : (
              <>
                {next ? <Card>{next}</Card> : null}
                {measures ? <Card>{measures}</Card> : null}
                {rest}
              </>
            )}
            <TrialNote parcels={[field]} />
          </View>
        </View>
      </ScrollView>
    );

  return (
    <View onLayout={onLayout} style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ headerShown: false, title: shown(field.name) }} />
      {map}
      <MapButton icon="back" label={t("common.goBack")} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      {mapHint}

      <MapPanel ref={panel}>
        {square ?? (
          <>
            {pastBanner}
            {about}
            {actions}
            {next}
            {measures}
            {squares.length > 0 ? <StateLegend /> : null}
            {rest}
          </>
        )}
        <TrialNote parcels={[field]} />
      </MapPanel>
    </View>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** Now, next week or in 2 weeks: its state. A tap shows it on the map. */
function NextCard({ period, status, date, passed, on, onPress }: { period: Period; status: Status; date: string; passed: boolean; on: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  const s = useLooks().STATUS[status];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      style={{
        flex: 1,
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 10,
        borderRadius: radius.card,
        borderWidth: 2,
        borderColor: on ? s.text : "transparent",
        backgroundColor: s.tint,
      }}
    >
      <AppText variant="small" color={s.text} style={{ textAlign: "center" }}>
        {t(`moderator.period.${period}`)}
      </AppText>
      <Icon name={s.icon} size={24} color={s.text} />
      <AppText variant="small" color={s.text} style={{ textAlign: "center", fontFamily: fonts.semibold }}>
        {t(`state.${stateOf(status)}`)}
      </AppText>
      <AppText variant="small" color={s.text} style={{ textAlign: "center" }}>
        {passed ? `${date}, ${t("moderator.passedShort")}` : date}
      </AppText>
    </Pressable>
  );
}

const MEASURES: Cause[] = ["vegetation", "chlorophyll", "water", "salinity"];

/** The average measures of a parcel's squares (seasonal transition and missing squares left out). */
function averageHealth(squares: FieldSquare[], score: number | undefined): Health | undefined {
  const used = squares.filter((sq) => sq.health && ["healthy", "notHealthy"].includes(stateOf(sq.byPeriod.today)));
  if (used.length === 0 || score === undefined) return undefined;
  const mean = (m: Cause) => used.reduce((sum, sq) => sum + sq.health![m], 0) / used.length;
  return { score, ...(Object.fromEntries(MEASURES.map((m) => [m, mean(m)])) as Record<Cause, number>) };
}

/** The tapped square: its state and reason, its measures, and what the model expects next. */
function SquarePart({ square, past, onClose }: { square: FieldSquare; past: boolean; onClose: () => void }) {
  const colors = useColors();
  const { t } = useTranslation();
  const now = square.byPeriod.today;
  const cause = square.causes.today;
  return (
    <>
      <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <AppText variant="title" accessibilityRole="header" style={{ flex: 1, fontSize: 24 }}>
            {t("moderator.square")}
          </AppText>
          <IconButton icon="close" label={t("common.close")} fill={colors.sunk} size={20} onPress={onClose} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
          <StatusChip status={now} />
          {cause ? <Tag tone={now === "critical" ? "danger" : "warning"} icon={CAUSE_ICON[cause]} text={t(`problem.${cause}`)} /> : null}
          <AppText variant="secondary">{t("owner.squareSize")}</AppText>
        </View>
      </View>
      {square.health ? <MeasureBars health={square.health} status={now} /> : null}
      {past
        ? null
        : PERIODS.slice(1).map((p) => (
            <View key={p} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
              <AppText variant="secondary" style={{ minWidth: 100 }}>
                {t(`moderator.period.${p}`)}
              </AppText>
              <StatusChip status={square.byPeriod[p]} size="sm" />
            </View>
          ))}
    </>
  );
}
