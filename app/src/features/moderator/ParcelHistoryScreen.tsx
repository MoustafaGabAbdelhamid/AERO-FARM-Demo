// A parcel's history: what the score did, its line, and every picture, newest first. Tap one to open the
// parcel as it was then.
import { Stack, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";
import { List } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { stateOf } from "@/constants/labels";
import { space } from "@/constants/theme";
import { useField, useFieldHistory } from "@/features/fields/hooks";
import type { WeekStatus } from "@/features/fields/types";
import { shortDate } from "@/lib/dates";
import { ScoreLine } from "./components/ScoreLine";
import { TrialNote } from "./components/TrialNote";
import { dayOf, trendOf } from "./scoreTrend";
import { useColors } from "@/lib/settings";

export function ParcelHistoryScreen({ id }: { id: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const { data: field } = useField(id);
  const { data: weeks = [], isPending, isError, refetch } = useFieldHistory(id);
  const trend = trendOf(weeks);
  const newest = weeks.filter((w) => w.status !== "noData").at(-1);

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("moderator.historyButton") }} />
      {isPending ? (
        <LoadingScreen />
      ) : isError ? (
        <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />
      ) : weeks.length === 0 ? (
        <StateMessage icon="oldData" title="" body={t("moderator.historyEmpty")} />
      ) : (
        <ScrollView contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg, paddingBottom: space.xxl }}>
          {field ? <AppText variant="secondary">{`${field.name} · ${field.farmName}`}</AppText> : null}
          <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
            {!trend ? t("moderator.noScore") : trend.kind === "steady" ? t("moderator.steady", { to: trend.to }) : t(`moderator.${trend.kind}`, { count: trend.weeks, from: trend.from, to: trend.to })}
          </AppText>
          <ScoreLine weeks={weeks} />
          <AppText variant="section" accessibilityRole="header">
            {t("moderator.everyPicture")}
          </AppText>
          <List>
            {[...weeks].reverse().map((w) => (
              <WeekRow key={w.weekStart} week={w} onPress={w.runId && w.status !== "noData" ? () => router.push({ pathname: "/field/[id]", params: w === newest ? { id } : { id, week: w.runId! } }) : undefined} />
            ))}
          </List>
          {field ? <TrialNote parcels={[field]} /> : null}
        </ScrollView>
      )}
    </View>
  );
}

function WeekRow({ week, onPress }: { week: WeekStatus; onPress?: () => void }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const date = shortDate(dayOf(week), 0, i18n.language);
  const score = week.score === undefined ? "" : String(Math.round(week.score));
  const words = week.status === "noData" ? t("moderator.clouds") : t(`state.${stateOf(week.status)}`);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={[date, words, score].filter(Boolean).join(", ")}
      style={({ pressed }) => ({
        minHeight: 56,
        flexDirection: "row",
        flexWrap: "wrap", // large text: the state goes under the date
        alignItems: "center",
        columnGap: 10,
        rowGap: space.xs,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        backgroundColor: pressed ? colors.pressed : "transparent",
      })}
    >
      <AppText variant="body" style={{ flexGrow: 1 }}>
        {date}
      </AppText>
      <StatusChip status={week.status} size="sm" text={words} />
      {score ? (
        <AppText variant="bodyStrong" style={{ minWidth: 26, textAlign: "center" }}>
          {score}
        </AppText>
      ) : null}
      <View style={{ width: 18 }}>{onPress ? <Icon name="forward" size={18} color={colors.textSecondary} weight="bold" /> : null}</View>
    </Pressable>
  );
}
