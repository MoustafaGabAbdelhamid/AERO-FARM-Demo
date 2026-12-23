// A parcel's history: every published week, newest first, with that week's condition and its
// main problem. Tap a week to open the parcel as it was that week.
import { Stack, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Appear, LoadingScreen } from "@/components/Motion";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { STATUS, stateOf } from "@/constants/labels";
import { colors, radius, space } from "@/constants/theme";
import { CAUSE_ICON } from "@/features/fields/advice";
import { useField, useFieldHistory } from "@/features/fields/hooks";
import { shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";

export function ParcelHistoryScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { data: field } = useField(id);
  const { data: history, isPending, isError, refetch } = useFieldHistory(id);

  const weeks = [...(history ?? [])].reverse(); // newest first
  const newest = weeks[0];

  return (
    <>
      <Stack.Screen options={{ title: field ? `${t("moderator.historyButton")} · ${shown(field.name)}` : t("moderator.historyButton") }} />
      {isPending ? (
        <LoadingScreen />
      ) : isError ? (
        <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={refetch} />
      ) : weeks.length === 0 ? (
        <StateMessage icon="oldData" title="" body={t("moderator.historyEmpty")} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxl }}>
          {weeks.map((w, i) => {
            const s = STATUS[w.status];
            const isNewest = w.runId === newest?.runId;
            return (
              <Appear key={w.runId} index={i}>
                <Pressable
                  onPress={() =>
                    router.push({ pathname: "/field/[id]", params: isNewest ? { id } : { id, week: w.runId } })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`${t("moderator.weekOf", { date: shortDate(w.weekStart, 0, i18n.language) })}, ${t(`state.${stateOf(w.status)}`)}`}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.md,
                    padding: space.md,
                    borderRadius: radius.card,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.pressed : colors.card,
                  })}
                >
                  <View style={{ flex: 1, gap: space.xs }}>
                    <AppText variant="bodyStrong">
                      {t("moderator.weekOf", { date: shortDate(w.weekStart, 0, i18n.language) })}
                      {isNewest ? ` · ${t("moderator.period.today")}` : ""}
                    </AppText>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                      <StatusChip status={w.status} size="sm" />
                      {w.score != null ? <AppText variant="bodyStrong">{`${Math.round(w.score)}%`}</AppText> : null}
                    </View>
                    {w.problem ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
                        <Icon name={CAUSE_ICON[w.problem]} size={18} color={s.text} />
                        <AppText variant="secondary" color={s.text}>
                          {t(`problem.${w.problem}`)}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <Icon name="forward" size={18} color={colors.textSecondary} />
                </Pressable>
              </Appear>
            );
          })}
        </ScrollView>
      )}
    </>
  );
}
