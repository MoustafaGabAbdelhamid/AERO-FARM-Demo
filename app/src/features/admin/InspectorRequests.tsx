// Admin, on an inspector's page: the reports asked from them and how far each one is. One that isn't
// answered yet can be cancelled; an answered one can be deleted with its reports.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { Banner } from "@/components/Label";
import { List, ListRow } from "@/components/List";
import { askFirst } from "@/components/Popup";
import { colors, space } from "@/constants/theme";
import { inspectionsRepo, type ReportRequest } from "@/features/inspector/inspectionsRepo";
import { squareNumbers } from "@/features/inspector/requestStyle";
import { StatusLabel } from "@/features/inspector/StatusLabel";
import { shown } from "@/lib/names";

export const useRequestsOf = (inspectorId: string) => useQuery({ queryKey: ["requests", "of", inspectorId], queryFn: () => inspectionsRepo.requests({ inspectorId }) });

export function InspectorRequests({ inspectorId, canAsk }: { inspectorId: string; canAsk: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const requests = useRequestsOf(inspectorId).data ?? [];
  const numbers = squareNumbers(requests);
  const [failed, setFailed] = useState(false);

  const cancel = (r: ReportRequest) => {
    const waiting = r.status === "waiting";
    const title = t(waiting ? "admin.requests.cancel" : "admin.requests.delete");
    askFirst({
      tone: "danger",
      icon: "remove",
      title,
      body: t(waiting ? "admin.requests.cancelConfirm" : "admin.requests.deleteConfirm", { parcel: r.parcelName }),
      yes: title,
      no: t("admin.requests.keep"),
      onYes: () =>
        void (async () => {
          setFailed(false);
          try {
            await (waiting ? inspectionsRepo.cancelRequest(r.id) : inspectionsRepo.deleteRequest(r.id));
            await queryClient.invalidateQueries({ queryKey: ["requests"] });
            await queryClient.invalidateQueries({ queryKey: ["inspections"] });
          } catch {
            setFailed(true);
          }
        })(),
    });
  };

  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.requests.title")}
      </AppText>
      {canAsk ? (
        <ButtonRow>
          <Button label={t("admin.requests.askFor")} icon="camera" onPress={() => router.push({ pathname: "/admin/ask", params: { inspector: inspectorId } })} />
        </ButtonRow>
      ) : (
        <AppText variant="secondary">{t("admin.requests.noAccess")}</AppText>
      )}
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      {requests.length === 0 ? (
        <AppText variant="secondary">{t("admin.requests.none")}</AppText>
      ) : (
        <List>
          {requests.map((r) => (
            <ListRow
              key={r.id}
              title={r.parcelName}
              sub={[numbers.has(r.id) ? t("inspect.squareN", { n: numbers.get(r.id) }) : t("inspect.wholeParcel"), r.farmName, t("admin.requests.photos", { count: r.photosNeeded })].join(" · ")}
              labels={<StatusLabel status={r.status} />}
              end={
                <IconButton
                  icon="remove"
                  color={colors.dangerText}
                  label={`${t(r.status === "waiting" ? "admin.requests.cancel" : "admin.requests.delete")}: ${shown(r.parcelName)}`}
                  onPress={() => cancel(r)}
                />
              }
            />
          ))}
        </List>
      )}
    </View>
  );
}
