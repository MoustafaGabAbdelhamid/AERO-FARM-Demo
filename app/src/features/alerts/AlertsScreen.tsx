// Alerts: what needs the farm owner now, with "Show me" and "I did it". Done ones move down to
// "Done", so the list never piles up.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { Tag } from "@/components/Label";
import { Card, List, ListRow } from "@/components/List";
import { Appear } from "@/components/Motion";
import { ParcelPicture } from "@/components/ParcelPicture";
import { showToast } from "@/components/Popup";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { needsAttention, STATUS } from "@/constants/labels";
import { space } from "@/constants/theme";
import { CAUSE_ICON, todoKey } from "@/features/fields/advice";
import { LookFirst } from "@/features/fields/components/LookFirst";
import { PictureDate } from "@/features/fields/components/PictureDate";
import { isStale, shortDate } from "@/lib/dates";
import { useAlerts, type Alert } from "./alertsStore";

export function AlertsScreen() {
  const { t, i18n } = useTranslation();
  const { fresh, done, markDone, undoDone } = useAlerts();
  const parcels = new Set(fresh.map((a) => a.field.id)).size;
  const finish = (id: string) => {
    markDone(id);
    showToast({ text: t("alerts.movedToDone"), action: t("alerts.undo"), onAction: () => undoDone(id) });
  };

  return (
    <RolePage over={t("alerts.title")} title={fresh.length === 0 && done.length > 0 ? t("alerts.allDoneTitle") : t("top.owner.alerts", { count: parcels })}>
      {fresh.length === 0 && done.length === 0 ? <StateMessage icon="alerts" title={t("alerts.emptyTitle")} body={t("alerts.emptyBody")} /> : null}
      {fresh.map((a, i) => (
        <Appear key={a.id} index={i}>
          <AlertCard alert={a} onDone={() => finish(a.id)} />
        </Appear>
      ))}
      {fresh.length === 0 && done.length > 0 ? <AppText variant="secondary">{t("alerts.allDoneBody")}</AppText> : null}
      {done.length > 0 ? (
        <View style={{ gap: space.md }}>
          <AppText variant="section" accessibilityRole="header">
            {t("alerts.done")}
          </AppText>
          <List>
            {done.map(({ alert, doneOn }) => (
              <ListRow
                key={alert.id}
                title={alert.field.name}
                sub={shortDate(doneOn, 0, i18n.language)}
                lead={<ParcelPicture field={alert.field} size={56} />}
                labels={<Tag text={t("owner.didIt")} tone="success" icon="done" />}
              />
            ))}
          </List>
          <AppText variant="caption">{t("alerts.coloursNote")}</AppText>
        </View>
      ) : null}
    </RolePage>
  );
}

function AlertCard({ alert, onDone }: { alert: Alert; onDone: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { field, status, cause } = alert;
  const forecast = alert.kind === "forecast_not_healthy";
  return (
    <Card>
      <View style={{ flexDirection: "row", gap: space.md }}>
        <ParcelPicture field={field} size={64} />
        <View style={{ flex: 1, gap: 5 }}>
          <AppText variant="bodyStrong" style={{ fontSize: 18, lineHeight: 27 }}>
            {forecast || !needsAttention(status) ? field.name : t("owner.alertTitle", { name: field.name })}
          </AppText>
          {forecast ? (
            <Tag text={t("alerts.forecastWhen")} tone="warning" />
          ) : cause ? (
            <Tag text={t(`problem.${cause}`)} tone={status === "critical" ? "danger" : "warning"} icon={CAUSE_ICON[cause]} />
          ) : (
            <Tag text={t("state.notHealthy")} tone="warning" icon={STATUS[status].icon} />
          )}
          <PictureDate day={alert.date} />
        </View>
      </View>
      {isStale(alert.date) ? <LookFirst updatedAt={alert.date} /> : null}
      <AppText variant="body">{forecast ? t("alerts.forecastTodo") : t(todoKey(status, cause))}</AppText>
      <ButtonRow>
        <Button label={t("alerts.showMe")} kind="secondary" onPress={() => router.push({ pathname: "/field/[id]", params: { id: field.id, focus: "problem" } })} />
        <Button label={t("alerts.didIt")} icon="done" onPress={onDone} />
      </ButtonRow>
    </Card>
  );
}
