// Alerts: newest first. Each says what changed and what to do, with "Show me" and "I did it".
// Done alerts move down to "Done", so the list never piles up.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Appear } from "@/components/Motion";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { STATUS, stateOf } from "@/constants/labels";
import { colors, radius, space, touch } from "@/constants/theme";
import { CAUSE_ICON, todoKey } from "@/features/fields/advice";
import { LookFirst } from "@/features/fields/components/LookFirst";
import { isStale, shortDate } from "@/lib/dates";
import { useAlerts, type Alert } from "./alertsStore";

export function AlertsScreen() {
  const { t } = useTranslation();
  const { fresh, done, markDone, undoDone } = useAlerts();
  // The last alert marked done, offered for Undo for a few seconds (a wrong tap in the sun is easy).
  const [justDone, setJustDone] = useState<string | null>(null);
  useEffect(() => {
    if (!justDone) return;
    const timer = setTimeout(() => setJustDone(null), 6000);
    return () => clearTimeout(timer);
  }, [justDone]);
  const finish = (id: string) => {
    markDone(id);
    setJustDone(id);
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.page }}>
      {/* Extra room at the bottom so the Undo bar never covers the last buttons. */}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 96, gap: space.md, flexGrow: 1 }}>
        <AppText variant="title" accessibilityRole="header">
          {t("alerts.title")}
        </AppText>

        {fresh.length === 0 && done.length === 0 ? (
          <StateMessage icon="alerts" title={t("alerts.emptyTitle")} body={t("alerts.emptyBody")} />
        ) : null}

        {fresh.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <AppText variant="section" accessibilityRole="header">
              {t("alerts.new")} ({fresh.length})
            </AppText>
            {fresh.map((a, i) => (
              <Appear key={a.id} index={i}>
                <AlertCard alert={a} onDone={() => finish(a.id)} />
              </Appear>
            ))}
          </View>
        ) : done.length > 0 ? (
          <StateMessage icon="healthy" title={t("alerts.allDoneTitle")} body={t("alerts.allDoneBody")} />
        ) : null}

        {done.length > 0 ? (
          <View style={{ gap: space.sm, marginTop: space.sm }}>
            <AppText variant="section" accessibilityRole="header">
              {t("alerts.done")} ({done.length})
            </AppText>
            <AppText variant="secondary">{t("alerts.coloursNote")}</AppText>
            {done.map(({ alert, doneOn }, i) => (
              <Appear key={alert.id} index={i}>
                <DoneRow alert={alert} doneOn={doneOn} />
              </Appear>
            ))}
          </View>
        ) : null}

      </ScrollView>

      {justDone ? (
        <UndoBar
          onUndo={() => {
            undoDone(justDone);
            setJustDone(null);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

function AlertCard({ alert, onDone }: { alert: Alert; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const date = shortDate(alert.date, 0, i18n.language);

  const { field, status, cause } = alert;
  const forecast = alert.kind === "forecast_not_healthy";
  const s = STATUS[status];
  return (
    <Card borderColor={s.border}>
      <AppText variant="caption">{t("alerts.newPicture", { date })}</AppText>
      <Header
        icon={cause ? CAUSE_ICON[cause] : s.icon}
        tint={s.tint}
        color={s.text}
        over={`${field.name} · ${t(`crop.${field.crop}`)}`}
        title={cause ? t(`problem.${cause}`) : t(`state.${stateOf(status)}`)}
        when={forecast ? t("alerts.forecastWhen") : cause ? t(`state.${stateOf(status)}`) : undefined}
      />
      {isStale(field.updatedAt) ? <LookFirst updatedAt={field.updatedAt} /> : null}
      <AppText variant="body">{forecast ? t("alerts.forecastTodo") : t(todoKey(status, cause))}</AppText>
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button
          label={t("alerts.showMe")}
          icon="showWhere"
          onPress={() => router.push({ pathname: "/field/[id]", params: { id: field.id, focus: "problem" } })}
        />
        <Button label={t("alerts.didIt")} icon="done" kind="secondary" onPress={onDone} />
      </View>
    </Card>
  );
}

function DoneRow({ alert, doneOn }: { alert: Alert; doneOn: string }) {
  const { t, i18n } = useTranslation();
  const label = `${alert.field.name}: ${t(alert.cause ? `problem.${alert.cause}` : `state.${stateOf(alert.status)}`)}`;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        minHeight: 56,
        paddingHorizontal: space.md,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <Icon name="done" size={22} color={STATUS.healthy.text} />
      <View style={{ flex: 1 }}>
        <AppText variant="secondary" numberOfLines={2}>
          {label}
        </AppText>
        <AppText variant="caption">{t("alerts.doneOn", { date: shortDate(doneOn, 0, i18n.language) })}</AppText>
      </View>
    </View>
  );
}

function Card({ borderColor, children }: { borderColor: string; children: React.ReactNode }) {
  return (
    <View
      style={{
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: 2,
        borderColor,
        backgroundColor: colors.card,
      }}
    >
      {children}
    </View>
  );
}

function Header({
  icon,
  tint,
  color,
  over,
  title,
  when,
}: {
  icon: IconName;
  tint: string;
  color: string;
  over: string;
  title: string;
  when?: string; // how soon to act, under the problem
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
      <View
        style={{ width: 52, height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: tint }}
      >
        <Icon name={icon} size={30} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="secondary" numberOfLines={1}>
          {over}
        </AppText>
        <AppText variant="section" color={color}>
          {title}
        </AppText>
        {when ? (
          <AppText variant="bodyStrong" color={color}>
            {when}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

// Bottom bar after "I did it" / "Got it": confirms the move and offers Undo for 6 seconds.
function UndoBar({ onUndo }: { onUndo: () => void }) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        position: "absolute",
        left: space.lg,
        right: space.lg,
        bottom: space.lg,
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingStart: space.lg,
        paddingEnd: space.xs,
        borderRadius: radius.card,
        backgroundColor: colors.text,
      }}
    >
      <Icon name="done" size={22} color={colors.onBrand} />
      <AppText variant="bodyStrong" color={colors.onBrand} style={{ flex: 1 }}>
        {t("alerts.movedToDone")}
      </AppText>
      <Pressable
        onPress={onUndo}
        accessibilityRole="button"
        style={{ minHeight: touch.min + 8, minWidth: 96, alignItems: "center", justifyContent: "center" }}
      >
        <AppText variant="bodyStrong" color={colors.onBrandLink}>
          {t("alerts.undo")}
        </AppText>
      </Pressable>
    </View>
  );
}
