// Admin: one request: its state, the inspector, what was sent for it. While nothing has been sent, the number
// of photos can be changed; while it isn't approved, it can be cancelled.
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Stepper } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Card, Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { Thumbnail } from "@/components/Photo";
import { askFirst } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { inspectionsRepo, type ReportRequest } from "@/features/inspector/inspectionsRepo";
import { isToDo, squareNumbers } from "@/features/inspector/requestStyle";
import { StatusLabel } from "@/features/inspector/StatusLabel";
import { dayAndTime, shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useReports } from "./reports";
import { useAllRequests } from "./ReportsScreen";
import { useColors } from "@/lib/settings";

export function RequestScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const list = useAllRequests();
  const request = list.data?.find((r) => r.id === id);
  if (list.isPending) return <LoadingScreen />;
  if (list.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />;
  if (!request) return <StateMessage icon="notFound" title="" body={t("admin.requests.notFound")} />;
  return <Request request={request} n={squareNumbers(list.data.filter((r) => r.inspectorId === request.inspectorId)).get(id)} />;
}

function Request({ request, n }: { request: ReportRequest; n?: number }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const sent = (useReports().data ?? []).filter((r) => r.requestId === request.id);
  const [failed, setFailed] = useState(false);
  const [photos, setPhotos] = useState(request.photosNeeded);

  const run = async (work: () => Promise<unknown>) => {
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
      setPhotos(request.photosNeeded);
    }
    await queryClient.invalidateQueries({ queryKey: ["requests"] });
  };
  const cancel = () =>
    askFirst({
      tone: "danger",
      icon: "close",
      title: t("admin.requests.cancelTitle"),
      body: t("admin.requests.cancelBody", { name: request.inspectorName ?? "" }),
      yes: t("admin.requests.cancel"),
      no: t("admin.requests.keep"),
      onYes: () => void run(() => inspectionsRepo.cancelRequest(request.id, request.parcelName)),
    });

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(request.parcelName) }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <View style={{ gap: space.sm }}>
          <AppText variant="secondary">{n ? t("admin.photos.squareOf", { farm: request.farmName, n }) : request.farmName}</AppText>
          <StatusLabel status={request.status} forAdmin />
          {request.status === "rejected" && request.lastReviewNote ? (
            <AppText variant="body" raw>
              {t("admin.photos.rejectedBecause", { reason: request.lastReviewNote })}
            </AppText>
          ) : null}
        </View>
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{t("admin.requests.photosNeeded")}</AppText>
              {request.status === "waiting" ? <AppText variant="caption">{t("admin.requests.photosHint")}</AppText> : null}
            </View>
            {request.status === "waiting" ? (
              <Stepper
                value={photos}
                min={1}
                max={10}
                onChange={(v) => {
                  setPhotos(v);
                  void run(() => inspectionsRepo.setPhotos(request.id, request.parcelName, v));
                }}
                fewer={t("admin.requests.fewer")}
                more={t("admin.requests.more")}
              />
            ) : (
              <AppText variant="section">{request.photosNeeded}</AppText>
            )}
          </View>
        </Card>
        <List>
          <ListRow
            title={request.inspectorName ?? ""}
            sub={t("inspect.askedOn", { date: shortDate(request.requestedAt.slice(0, 10), 0, i18n.language) })}
            lead={<Lead icon="account" />}
            onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: request.inspectorId } })}
          />
        </List>
        {sent.length > 0 ? (
          <View style={{ gap: space.md }}>
            <AppText variant="section" accessibilityRole="header">
              {t("admin.requests.sent")}
            </AppText>
            <List>
              {sent.map((r) => (
                <ListRow
                  key={r.id}
                  title={t("admin.photos.made", { when: dayAndTime(r.photoDate, i18n.language) })}
                  lead={<Thumbnail path={r.photoPaths[0]} />}
                  labels={<StatusLabel status={r.review ?? "pending"} forAdmin />}
                  onPress={() => router.push({ pathname: "/admin/report/[id]", params: { id: r.id } })}
                />
              ))}
            </List>
          </View>
        ) : null}
        {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
        {isToDo(request) ? <Button label={t("admin.requests.cancel")} icon="close" kind="dangerQuiet" inline onPress={cancel} /> : null}
      </FormScroll>
    </View>
  );
}
