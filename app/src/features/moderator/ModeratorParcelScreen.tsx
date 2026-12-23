// Moderator parcel screen, with the low-level details: every 10 m square in its colour for this
// week, next week or the week after (forecasts are for moderators only), the parcel's score and
// measures, how many squares are in each state, and the week-by-week history. Tap a square to see
// its own numbers. Tap a week (or a card in History) to see the parcel as it was that week
// (?week=<run id>), without forecasts.
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Appear, LoadingScreen } from "@/components/Motion";
import { Button } from "@/components/Button";
import { CropLabel } from "@/components/CropIcon";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { StateLegend } from "@/components/StateLegend";
import { STATUS, stateOf, type HealthState } from "@/constants/labels";
import { colors, radius, space, touch } from "@/constants/theme";
import {
  useField,
  useFieldHistory,
  useFieldSquares,
} from "@/features/fields/hooks";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { PERIODS, type Cause, type Field, type FieldSquare, type Health, type Period } from "@/features/fields/types";
import { dayAndMonth, shortDate } from "@/lib/dates";
import { areaLabelValues } from "@/lib/geo";
import { shown } from "@/lib/names";
import { MeasureBars } from "./components/MeasureBars";
import { StatusCell } from "./components/StatusCell";
import { WeekButtons } from "./components/WeekButtons";

const MAP_HEIGHT = 340;

const NO_SQUARES: FieldSquare[] = [];

export function ModeratorParcelScreen({ id, week }: { id: string; week?: string }) {
  const { t } = useTranslation();
  const { data: field, isPending, isError, refetch } = useField(id);
  if (isPending)
    return <LoadingScreen map />;
  if (isError)
    return (
      <StateMessage
        icon="offline"
        title={t("home.errorTitle")}
        body={t("home.errorBody")}
        actionLabel={t("common.retry")}
        onAction={refetch}
      />
    );
  if (!field)
    return <StateMessage icon="notFound" title="" body={t("field.notFound")} />;
  return <ParcelDetail field={field} runId={week} />;
}

function ParcelDetail({ field, runId }: { field: Field; runId?: string }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [chosen, setPeriod] = useState<Period>("today");
  const past = !!runId; // looking at an earlier week
  const period: Period = past ? "today" : chosen; // a past week has no forecasts here
  const { data: squares = NO_SQUARES } = useFieldSquares(field.id, runId);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const { data: history = [] } = useFieldHistory(field.id);
  const week = past ? history.find((w) => w.runId === runId) : undefined;
  const newest = history[history.length - 1];
  const status = past ? (week?.status ?? "noData") : field.status[period];
  const problem = past ? week?.problem : field.problems[period];
  const s = STATUS[status];

  // Tap a week: the newest is "this week"; any other opens the parcel as it was then.
  const openWeek = (runIdOfWeek: string) => {
    if (runIdOfWeek === newest?.runId) {
      if (past) router.replace({ pathname: "/field/[id]", params: { id: field.id } });
      else setPeriod("today");
    } else if (past) router.setParams({ week: runIdOfWeek });
    else router.push({ pathname: "/field/[id]", params: { id: field.id, week: runIdOfWeek } });
  };

  // The squares in the chosen week's colours, and how many are in each state.
  const shownSquares = useMemo(() => squares.map((sq) => ({ ...sq, status: sq.byPeriod[period] })), [squares, period]);
  const selected = shownSquares.find((sq) => sq.key === selectedKey) ?? null;
  const shares = useMemo(() => {
    const counts = new Map<HealthState, number>();
    for (const sq of shownSquares) counts.set(stateOf(sq.status), (counts.get(stateOf(sq.status)) ?? 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([state, n]) => ({ state, n, pct: Math.round((100 * n) / shownSquares.length) }));
  }, [shownSquares]);
  // The measures belong to the picture: a past week's are the average of its squares.
  const health = past ? averageHealth(squares, week?.score) : field.health;
  const pictureDate = past ? (week?.pictureDate ?? week?.weekStart) : field.updatedAt;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.page }}
      contentContainerStyle={{ paddingBottom: space.xxl }}
    >
      <Stack.Screen options={{ title: shown(field.name) }} />

      <View style={{ height: MAP_HEIGHT }}>
        <FieldMap
          field={field}
          squares={shownSquares}
          selected={selected}
          onSelect={(sq) => setSelectedKey(sq?.key ?? null)}
          bottomInset={0}
        />
      </View>

      <View style={{ padding: space.lg, gap: space.lg }}>
        {selected ? <Appear><SquareDetails square={selected} past={past} onClose={() => setSelectedKey(null)} /></Appear> : <AppText variant="caption">{t("moderator.squaresNote")}</AppText>}

        {past ? (
          <View style={{ gap: space.sm, padding: space.md, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.brand, backgroundColor: colors.selectedTint }}>
            <AppText variant="bodyStrong">
              {t("moderator.weekOf", { date: week ? shortDate(week.weekStart, 0, i18n.language) : "" })}
            </AppText>
            <AppText variant="secondary">{t("moderator.pastNote")}</AppText>
            <View style={{ flexDirection: "row" }}>
              <Button
                label={t("moderator.backToNow")}
                icon="thisWeek"
                kind="secondary"
                onPress={() => router.replace({ pathname: "/field/[id]", params: { id: field.id } })}
              />
            </View>
          </View>
        ) : (
          <WeekButtons
            value={period}
            onChange={setPeriod}
            pictureDate={field.updatedAt}
          />
        )}

        {/* The parcel's overall condition in the chosen week */}
        <View
          accessibilityLiveRegion="polite"
          style={{
            gap: space.xs,
            padding: space.lg,
            borderRadius: radius.card,
            borderWidth: 1.5,
            borderStyle: s.dashed ? "dashed" : "solid",
            borderColor: s.border,
            backgroundColor: s.tint,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.sm,
            }}
          >
            <Icon name={s.icon} size={28} color={s.text} />
            <AppText variant="section" color={s.text} style={{ flex: 1 }}>
              {t(`state.${stateOf(status)}`)}
              {problem ? ` · ${t(`problem.${problem}`)}` : ""}
            </AppText>
          </View>
          {shares.map(({ state, n, pct }) => (
            <AppText key={state} variant="secondary" color={s.text}>
              {`${t(`state.${state}`)}: ${t("moderator.squaresCount", { count: n })} (${pct}%)`}
            </AppText>
          ))}
        </View>

        <StateLegend />

        {period === "today" && health ? (
          <View style={{ gap: space.sm }}>
            <AppText variant="section" accessibilityRole="header">
              {t("moderator.numbers")}
            </AppText>
            <MeasureBars health={health} />
            <AppText variant="caption">
              {t("moderator.numbersNote", { date: pictureDate ? shortDate(pictureDate, 0, i18n.language) : "" })}
            </AppText>
          </View>
        ) : null}

        <View style={{ gap: space.xs }}>
          <CropLabel
            crop={field.crop}
            label={t(`crop.${field.crop}`)}
            size={22}
          />
          <AppText variant="secondary">
            {t("common.area", areaLabelValues(field.areaHa))} · {field.farmName}
          </AppText>
        </View>

        {/* Week by week: this parcel's condition in every published week */}
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <AppText variant="section" accessibilityRole="header" style={{ flex: 1 }}>
              {t("moderator.history")}
            </AppText>
            <Pressable
              onPress={() => router.push({ pathname: "/history", params: { id: field.id } })}
              accessibilityRole="button"
              hitSlop={8}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: space.xs,
                paddingHorizontal: space.md,
                paddingVertical: space.xs,
                borderRadius: radius.pill,
                borderWidth: 1.5,
                borderColor: colors.brand,
                backgroundColor: pressed ? colors.pressed : "transparent",
              })}
            >
              <Icon name="history" size={18} color={colors.brand} />
              <AppText variant="bodyStrong" color={colors.brand}>
                {t("moderator.historyButton")}
              </AppText>
            </Pressable>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.xs }}
          >
            {history.map((w) => {
              const { day, month } = dayAndMonth(w.weekStart, i18n.language);
              const shownNow = past ? w.runId === runId : w.runId === newest?.runId;
              return (
                <Pressable
                  key={w.weekStart}
                  onPress={() => openWeek(w.runId)}
                  accessibilityRole="button"
                  accessibilityLabel={`${shortDate(w.weekStart, 0, i18n.language)}, ${t(`state.${stateOf(w.status)}`)}`}
                  accessibilityState={{ selected: shownNow }}
                  style={({ pressed }) => ({
                    width: 52,
                    gap: 4,
                    alignItems: "stretch",
                    paddingVertical: 4,
                    borderRadius: radius.card,
                    borderWidth: 2,
                    borderColor: shownNow ? colors.brand : "transparent",
                    backgroundColor: pressed ? colors.pressed : "transparent",
                  })}
                >
                  <View style={{ flexDirection: "row", paddingHorizontal: 2 }}>
                    <StatusCell status={w.status} iconOnly />
                  </View>
                  <AppText variant="bodyStrong" style={{ textAlign: "center" }}>
                    {day}
                  </AppText>
                  <AppText variant="caption" style={{ textAlign: "center", marginTop: -4 }}>
                    {month}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
          <AppText variant="caption">{t("moderator.historyNote")}</AppText>
        </View>
      </View>
    </ScrollView>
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
function SquareDetails({ square, past, onClose }: { square: FieldSquare; past: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const s = STATUS[square.byPeriod.today];
  const cause = square.causes.today;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ gap: space.sm, padding: space.md, borderRadius: radius.card, borderWidth: 1.5, borderColor: s.border, backgroundColor: colors.card }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <Icon name={s.icon} size={26} color={s.text} />
        <View style={{ flex: 1 }}>
          <AppText variant="caption">{t("moderator.square")}</AppText>
          <AppText variant="bodyStrong" color={s.text}>
            {t(`state.${stateOf(square.byPeriod.today)}`)}
            {cause ? ` · ${t(`problem.${cause}`)}` : ""}
          </AppText>
        </View>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          hitSlop={8}
          style={{ width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="close" size={20} color={colors.text} weight="bold" />
        </Pressable>
      </View>
      {square.health ? <MeasureBars health={square.health} /> : null}
      {past
        ? null
        : PERIODS.slice(1).map((p) => (
            <AppText key={p} variant="secondary">
              {t(`moderator.period.${p}`)}: {t(`state.${stateOf(square.byPeriod[p])}`)}
              {square.causes[p] ? ` · ${t(`problem.${square.causes[p]}`)}` : ""}
            </AppText>
          ))}
    </View>
  );
}
