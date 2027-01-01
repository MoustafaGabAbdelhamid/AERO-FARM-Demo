// Admin: one request: its place on the map, its state, the inspector, what was sent for it. While nothing has been
// sent, the number of photos can be changed; while it is open, it can go to another inspector or be cancelled.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { Stepper } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Card, ChoiceMark, Lead, List, ListRow } from "@/components/List";
import { LoadingScreen, Skeleton } from "@/components/Motion";
import { Thumbnail } from "@/components/Photo";
import { askFirst, showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { radius, space } from "@/constants/theme";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField } from "@/features/fields/hooks";
import { inspectionsRepo, type ReportRequest } from "@/features/inspector/inspectionsRepo";
import { isToDo, squareNumbers } from "@/features/inspector/requestStyle";
import { StatusLabel } from "@/features/inspector/StatusLabel";
import { dayAndTime, shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { adminRepo } from "./adminRepo";
import { useReports } from "./reports";
import { useAllRequests } from "./ReportsScreen";
import { useColors, useLooks } from "@/lib/settings";
import { useWide } from "@/lib/useWide";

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
  const { NEEDS_REPORT } = useLooks();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const field = useField(request.parcelId).data;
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
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: wide ? 1200 : 720, alignSelf: "center", flexDirection: wide ? "row" : "column", alignItems: wide ? "flex-start" : "stretch", padding: space.lg, gap: space.lg }}>
        {/* The parcel and the square to visit. No crop health: the admin doesn't see it here. */}
        <View style={{ flex: wide ? 3 : undefined, height: wide ? 560 : 240, borderRadius: radius.card, overflow: "hidden" }}>
          {field ? <FieldMap field={field} squares={[]} selected={null} onSelect={() => {}} bottomInset={0} marks={request.square ? [{ key: "asked", corners: request.square, color: NEEDS_REPORT.solid }] : []} /> : <Skeleton height={wide ? 560 : 240} />}
        </View>
        <View style={{ flex: wide ? 2 : undefined, gap: space.lg }}>
        <AppText variant="secondary">{n ? t("admin.photos.squareOf", { farm: request.farmName, n }) : request.farmName}</AppText>
        {/* The request in one card: its state, who goes, how many photos, and the last answer. */}
        <List>
          <View style={{ alignItems: "flex-start", padding: space.lg }}>
            <StatusLabel status={request.status} forAdmin />
          </View>
          <ListRow
            title={request.inspectorName ?? ""}
            sub={t("inspect.askedOn", { date: shortDate(request.requestedAt.slice(0, 10), 0, i18n.language) })}
            lead={<Lead icon="account" />}
            onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: request.inspectorId } })}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg }}>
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
          {request.status === "rejected" && request.lastReviewNote ? (
            <View style={{ padding: space.lg }}>
              <AppText variant="body" raw>
                {t("admin.photos.rejectedBecause", { reason: request.lastReviewNote })}
              </AppText>
            </View>
          ) : null}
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
        {isToDo(request) ? <AnotherInspector request={request} /> : null}
        {isToDo(request) ? <Button label={t("admin.requests.cancel")} icon="close" kind="dangerQuiet" onPress={cancel} /> : null}
        </View>
      </FormScroll>
    </View>
  );
}

/** The same visit for somebody else, when this inspector can't go. It needs internet. */
function AnotherInspector({ request }: { request: ReportRequest }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const others = useQuery({ queryKey: ["admin", "inspectorsFor", request.id], queryFn: () => adminRepo.otherInspectors(request.id), enabled: open });
  const to = others.data?.find((p) => p.id === chosen);

  const move = async () => {
    if (!to) return;
    setBusy(true);
    setFailed(false);
    try {
      const { id } = await adminRepo.moveRequest(request.id, to.id);
      showToast({ text: t("admin.requests.moved", { name: shown(to.name) }) });
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      if (id) router.replace({ pathname: "/admin/request/[id]", params: { id } });
    } catch {
      setFailed(true);
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    }
    setBusy(false);
  };

  if (!open) return <Button label={t("admin.requests.another")} icon="people" kind="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.requests.another")}
      </AppText>
      {others.isPending ? (
        <Skeleton height={64} />
      ) : others.isError ? (
        <Banner tone="warning" icon="offline" title={t("offline.needsInternet")} />
      ) : others.data.length === 0 ? (
        <Banner tone="warning" title={t("admin.requests.nobodyElse")} />
      ) : (
        <>
          <List>
            {others.data.map((p) => (
              <ListRow key={p.id} role="radio" title={p.name} sub={t("suggest.openRequests", { count: p.open })} lead={<ChoiceMark on={chosen === p.id} one />} selected={chosen === p.id} onPress={() => setChosen(p.id)} />
            ))}
          </List>
          <AppText variant="secondary">{t("admin.requests.willSee", { name: shown(request.inspectorName ?? "") })}</AppText>
          <ButtonRow>
            <Button label={to ? t("admin.requests.moveTo", { name: shown(to.name) }) : t("admin.requests.another")} onPress={() => void move()} disabled={busy || !to} />
          </ButtonRow>
        </>
      )}
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
    </Card>
  );
}
