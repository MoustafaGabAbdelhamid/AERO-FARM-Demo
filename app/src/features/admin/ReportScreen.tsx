// Admin: one report on one page: its photos, the recorded and the seen crop, who, when, where, and the
// note. Approve it, or reject it with a reason: then it goes back to the inspector to redo.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button, ButtonRow } from "@/components/Button";
import { CropIcon } from "@/components/CropIcon";
import { NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import { ChoiceChips, TextField } from "@/components/Form";
import { Icon, type IconName } from "@/components/Icon";
import { Banner } from "@/components/Label";
import { Card } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { Photo } from "@/components/Photo";
import { Sheet, showToast, tell } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";

import { fonts, mapStyle, radius, space } from "@/constants/theme";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField } from "@/features/fields/hooks";
import type { Crop } from "@/features/fields/types";
import { useCrops } from "@/features/inspector/hooks";
import { inspectionsRepo, type Inspection } from "@/features/inspector/inspectionsRepo";
import { squareNumbers } from "@/features/inspector/requestStyle";
import { StatusLabel } from "@/features/inspector/StatusLabel";
import { dayAndTime } from "@/lib/dates";
import { ApiError } from "@/lib/api";
import { both, shown } from "@/lib/names";
import { outbox } from "@/lib/offline/outbox";
import { CropAfter, CropQuestion } from "./CropQuestion";
import { ReportMarks } from "./ReportMarks";
import { otherCrop, useReports } from "./reports";
import { useColors, useLooks } from "@/lib/settings";
import { useWide } from "@/lib/useWide";

const READY = ["dark", "unclear", "place"] as const; // the usual reasons to reject
type Ready = (typeof READY)[number];

export function ReportScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const list = useReports();
  const report = list.data?.find((r) => r.id === id);
  if (list.isPending) return <LoadingScreen />;
  if (list.isError)
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />;
  if (!report) return <StateMessage icon="notFound" title="" body={t("admin.photos.notFound")} />;
  return <Report report={report} />;
}

function Report({ report }: { report: Inspection }) {
  const { NEEDS_REPORT } = useLooks();
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const queryClient = useQueryClient();
  const crops = useCrops().data ?? [];
  const nameOf = useCropName();
  const field = useField(report.parcelId).data;
  const requests = useQuery({ queryKey: ["requests", "all"], queryFn: () => inspectionsRepo.requests() }).data ?? [];
  const request = requests.find((r) => r.id === report.requestId);
  const number = request && squareNumbers(requests.filter((r) => r.inspectorId === request.inspectorId)).get(request.id);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const [reason, setReason] = useState("");
  const different = otherCrop(report, field, crops);
  const waits = !report.review && !!report.requestId;
  const seenIds = [report.cropId ?? NOTHING_PLANTED, ...(report.secondCropId === null ? [] : [report.secondCropId])];
  const late = Date.parse(report.receivedAt) - Date.parse(report.photoDate) > 15 * 60_000; // it waited on the phone for a signal
  const distance = Math.round(report.distanceM ?? 0);
  const place = report.forSquare ? (distance >= 1 ? "nearSquare" : "insideSquare") : distance >= 1 ? "nearEdge" : "inside";

  const [asking, setAsking] = useState<"approved" | "later" | null>(null); // the question about the crop

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["inspections"] });
    await queryClient.invalidateQueries({ queryKey: ["requests"] });
  };
  /** Saves the answer and says so. Then back to the list, or first the question about the crop. */
  const answer = async (approve: boolean) => {
    setBusy(true);
    setFailed(false);
    try {
      await inspectionsRepo.review(report.id, report.parcelName, approve, approve ? undefined : reason);
    } catch (e) {
      setBusy(false);
      const theirs = e instanceof ApiError && e.message === "changed" ? e.now : undefined;
      if (!theirs) return setFailed(true);
      // Another admin was faster: the first decision counts.
      const change = outbox.list().find((c) => c.kind === "review" && c.state === "choose" && c.path.includes(report.id));
      if (change) await outbox.throwAway(change);
      tell({ tone: "warning", icon: "info", title: t("admin.photos.decidedBy", { name: shown(both(theirs.by ?? "", theirs.byEn)) }), body: t(theirs.value === "approved" ? "admin.photos.decidedApproved" : "admin.photos.decidedRejected", { when: dayAndTime(theirs.at ?? "", i18n.language) }) });
      await refresh();
      return;
    }
    if (approve && different && field) {
      setAsking("approved");
      setBusy(false);
    } else {
      showToast({ text: t(approve ? "admin.photos.approvedToast" : "admin.photos.rejectedToast") });
      if (router.canGoBack()) router.back();
      else router.replace("/reports");
    }
    await refresh();
  };

  const about = (
    <View style={{ gap: space.sm }}>
      <AppText variant="secondary">{number ? t("admin.photos.squareOf", { farm: report.farmName, n: number }) : report.farmName}</AppText>
      {waits || !report.requestId ? null : <StatusLabel status={report.review ?? "pending"} forAdmin />}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <ReportMarks report={report} />
      </View>
      {report.review === "rejected" && report.reviewNote ? <AppText variant="body" raw>{t("admin.photos.rejectedBecause", { reason: report.reviewNote })}</AppText> : null}
    </View>
  );
  const photos = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
      {report.photoPaths.map((path, n) => (
        <Photo key={path} path={path} label={t("admin.photos.photoOf", { parcel: shown(report.parcelName), n: n + 1 })} />
      ))}
    </View>
  );
  const seen = (
    <>
      <View style={{ flexDirection: "row", gap: space.md }}>
        <CropBox title={t("admin.photos.recorded")} crops={field ? [{ crop: field.crop, name: t(`crop.${field.crop}`) }] : []} />
        <CropBox title={t("admin.photos.seen")} attention={different} crops={seenIds.map((c) => ({ crop: crops.find((x) => x.id === c)?.crop ?? "none", name: nameOf(crops, c) }))} />
      </View>
      {report.review === "approved" && report.requestId && field ? <CropAfter report={report} field={field} different={different} onAsk={() => setAsking("later")} /> : null}
      {report.isMixed ? <AppText variant="secondary">{t("admin.photos.mixed")}</AppText> : null}
    </>
  );
  const facts = (
    <>
      {report.inspectorName ? <Fact icon="account" text={report.inspectorName} /> : null}
      <Fact
        icon="oldData"
        text={t("admin.photos.made", { when: dayAndTime(report.photoDate, i18n.language) })}
        more={late ? t("admin.photos.arrived", { when: dayAndTime(report.receivedAt, i18n.language) }) : undefined}
      />
      <Fact icon="gps" text={t(`admin.photos.place.${place}`, { m: distance })} more={t("admin.photos.gps", { acc: Math.round(report.gpsAccuracyM) })} />
      {report.note ? <Fact icon="note" text={report.note} written /> : null}
    </>
  );
  // The asked square, and a dot where the photos were taken. No crop health.
  const map = field ? (
    <View style={{ height: wide ? 600 : 200, borderRadius: radius.card, overflow: "hidden" }}>
      <FieldMap
        field={field}
        squares={[]}
        selected={null}
        onSelect={() => {}}
        bottomInset={0}
        marks={[
          ...(request?.square ? [{ key: "asked", corners: request.square, color: NEEDS_REPORT.solid }] : []),
          { key: "taken", corners: dotAt(report.lat, report.lng), color: mapStyle.line },
        ]}
      />
    </View>
  ) : null;
  const end = (
    <>
      {waits ? <AppText variant="caption">{t("admin.photos.crops")}</AppText> : null}
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
    </>
  );
  const buttons = waits ? (
    <>
      <Button label={t("admin.photos.reject")} kind="dangerQuiet" onPress={() => setRejecting(true)} disabled={busy} />
      <Button label={t("admin.photos.approve")} icon="gotIt" onPress={() => void answer(true)} disabled={busy} />
    </>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(report.parcelName) }} />
      {wide ? (
        // A computer shows the report and the map side by side, with the answer under the report.
        <ScrollView contentContainerStyle={{ width: "100%", maxWidth: 1200, alignSelf: "center", flexDirection: "row", alignItems: "flex-start", padding: space.xl, gap: space.lg }}>
          <View style={{ flex: 1, gap: space.lg }}>
            <Card>
              {about}
              {facts}
            </Card>
            <Card>{photos}</Card>
            {seen}
            {end}
            {buttons ? <ButtonRow>{buttons}</ButtonRow> : null}
          </View>
          <View style={{ flex: 1, gap: space.sm }}>
            {map}
            <AppText variant="caption">{t("admin.photos.mapKey")}</AppText>
          </View>
        </ScrollView>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg, paddingBottom: space.xxl }}>
            {about}
            {photos}
            {seen}
            <Card>{facts}</Card>
            {map}
            {end}
          </ScrollView>
          {buttons ? <BottomBar>{buttons}</BottomBar> : null}
        </>
      )}

      <Sheet visible={rejecting} title={t("admin.photos.rejectTitle")} onClose={() => setRejecting(false)}>
        <ChoiceChips
          value={ready}
          onChange={(r) => {
            setReady(r);
            setReason(t(`admin.photos.message.${r}`));
          }}
          choices={READY.map((r) => ({ value: r, label: t(`admin.photos.ready.${r}`) }))}
        />
        <TextField label={t("admin.photos.reason")} value={reason} onChangeText={setReason} maxLength={300} multiline />
        <ButtonRow>
          <Button
            label={t("admin.photos.sendReject")}
            kind="danger"
            onPress={() => {
              setRejecting(false);
              void answer(false);
            }}
          />
        </ButtonRow>
        <ButtonRow>
          <Button label={t("common.goBack")} kind="quiet" onPress={() => setRejecting(false)} />
        </ButtonRow>
      </Sheet>
      {asking && field ? <CropQuestion report={report} field={field} justApproved={asking === "approved"} onClose={() => setAsking(null)} /> : null}
    </View>
  );
}

function CropBox({ title, crops, attention = false }: { title: string; crops: { crop: Crop; name: string }[]; attention?: boolean }) {
  const colors = useColors();
  const words = attention ? colors.warningText : colors.text;
  return (
    <View style={{ flex: 1, gap: space.xs, padding: space.md, borderRadius: radius.card, backgroundColor: attention ? colors.warningTint : colors.sunk }}>
      <AppText variant="caption" color={attention ? colors.warningText : colors.textSecondary}>
        {title}
      </AppText>
      {crops.map((c) => (
        <View key={c.name} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <CropIcon crop={c.crop} size={22} />
          <AppText variant="bodyStrong" color={words} style={{ flexShrink: 1 }}>
            {c.name}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** written: somebody's own words, shown exactly so (names are given in English letters, sentences are not). */
function Fact({ icon, text, more, written }: { icon: IconName; text: string; more?: string; written?: boolean }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <Icon name={icon} size={22} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <AppText variant="secondary" color={colors.text} style={{ fontFamily: fonts.regular }} raw={written}>
          {text}
        </AppText>
        {more ? <AppText variant="caption">{more}</AppText> : null}
      </View>
    </View>
  );
}

/** A small round mark, 3 m wide, where the photos were taken. */
function dotAt(latitude: number, longitude: number) {
  const metre = 1 / 111320;
  const k = Math.cos((latitude * Math.PI) / 180);
  return Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return { latitude: latitude + 1.5 * metre * Math.sin(a), longitude: longitude + (1.5 * metre * Math.cos(a)) / k };
  });
}
