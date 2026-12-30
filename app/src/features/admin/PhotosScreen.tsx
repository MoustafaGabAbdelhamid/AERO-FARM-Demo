// Admin: inspector reports to review. Each shows its photos, where and when it was taken, how far
// from the parcel, the crop the inspector saw (and a second one if two are planted) and his note.
// Approve, or reject with an optional reason; a rejected report goes back to the inspector to redo.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Appear, Skeleton } from "@/components/Motion";
import { Button, ButtonRow } from "@/components/Button";
import { Card, ChoiceChips, Notice, TextField } from "@/components/Form";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space } from "@/constants/theme";
import { inspectionsRepo, type CropChoice, type Inspection } from "@/features/inspector/inspectionsRepo";
import { REQUEST_STYLE } from "@/features/inspector/requestStyle";
import { askFirst, Sheet } from "@/components/Popup";
import { localName } from "@/lib/i18n";
import { AdminPage } from "./AdminPage";

type Filter = "waiting" | "approved" | "rejected" | "all";

export function PhotosScreen() {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>("waiting");
  const list = useQuery({ queryKey: ["inspections", "all"], queryFn: () => inspectionsRepo.list() });
  const crops = useQuery({ queryKey: ["crops"], queryFn: inspectionsRepo.crops, staleTime: Infinity });
  const waiting = (list.data ?? []).filter((i) => !i.review && !!i.requestId).length;
  const shown = (list.data ?? []).filter((i) =>
    filter === "all" ? true : filter === "waiting" ? !i.review && !!i.requestId : i.review === filter,
  );

  return (
    <AdminPage
      over={t("tabs.reports")}
      title={list.isPending ? t("top.loading") : list.isError ? t("tabs.reports") : t("top.admin.reports", { count: waiting })}
      refreshing={list.isRefetching}
      onRefresh={() => void list.refetch()}
    >
      <ChoiceChips
        value={filter}
        onChange={setFilter}
        choices={[
          { value: "waiting", label: t("admin.photos.waiting") },
          { value: "approved", label: t("admin.photos.approved") },
          { value: "rejected", label: t("admin.photos.rejected") },
          { value: "all", label: t("admin.photos.all") },
        ]}
      />
      {list.isPending ? (
        <Skeleton height={200} />
      ) : list.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />
      ) : shown.length === 0 ? (
        <StateMessage icon="photo" title={t("admin.photos.emptyTitle")} body={t(`admin.photos.empty.${filter}`)} />
      ) : (
        shown.map((i, n) => (
          <Appear key={i.id} index={n}>
            <ReportCard item={i} crops={crops.data ?? []} />
          </Appear>
        ))
      )}
    </AdminPage>
  );
}

export function cropText(t: (k: string) => string, crops: CropChoice[], id: number | null) {
  if (id == null) return t("inspect.nothingPlanted");
  const c = crops.find((x) => x.id === id);
  return c ? (c.crop === "none" ? localName(c.nameEn, c.nameAr) : t(`crop.${c.crop}`)) : "—";
}

function ReportCard({ item, crops }: { item: Inspection; crops: CropChoice[] }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const when = new Date(item.photoDate).toLocaleString(i18n.language === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  // Old reports from before requests have no state.
  const state = item.review ?? (item.requestId ? "pending" : null);

  const remove = () =>
    askFirst({ tone: "danger", icon: "remove", title: t("admin.photos.delete"), body: t("admin.photos.deleteConfirm", { parcel: item.parcelName }), yes: t("admin.photos.delete"), onYes: () =>
      void (async () => {
        setBusy(true);
        setError(false);
        try {
          if (item.requestId) await inspectionsRepo.deleteRequest(item.requestId);
          else await inspectionsRepo.deleteOldReport(item);
          await queryClient.invalidateQueries({ queryKey: ["inspections"] });
          await queryClient.invalidateQueries({ queryKey: ["requests"] });
        } catch {
          setError(true);
        } finally {
          setBusy(false);
        }
      })() });

  const review = async (approve: boolean) => {
    setBusy(true);
    setError(false);
    try {
      await inspectionsRepo.review(item.id, approve, approve ? undefined : reason);
      await queryClient.invalidateQueries({ queryKey: ["inspections"] });
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card borderColor={item.review ? REQUEST_STYLE[item.review].border : undefined}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {item.photoPaths.map((path, n) => (
          <ReportPhoto key={path} path={path} label={t("admin.photos.photoOf", { parcel: item.parcelName, n: n + 1 })} wide={item.photoPaths.length === 1} />
        ))}
      </ScrollView>
      <View style={{ gap: 2 }}>
        <AppText variant="section">
          {item.parcelName} · {item.farmName}
        </AppText>
        <AppText variant="secondary">
          {item.inspectorName ?? "—"} · {when}
        </AppText>
        {state ? (
          <AppText variant="caption" style={{ color: REQUEST_STYLE[state].text }}>
            {t(`inspect.state.${state}`)}
          </AppText>
        ) : null}
      </View>
      <AppText variant="bodyStrong">
        {t("admin.photos.cropSeen", { crop: cropText(t, crops, item.cropId) })}
        {item.secondCropId != null ? ` + ${cropText(t, crops, item.secondCropId)}` : ""}
      </AppText>
      {item.isMixed ? <AppText variant="body">{t("admin.photos.mixed")}</AppText> : null}
      {item.note ? <AppText variant="body">“{item.note}”</AppText> : null}
      {item.review === "rejected" && item.reviewNote ? (
        <AppText variant="body">{t("admin.photos.rejectedBecause", { reason: item.reviewNote })}</AppText>
      ) : null}
      <Pressable
        onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${item.lat.toFixed(6)},${item.lng.toFixed(6)}`)}
        accessibilityRole="link"
      >
        <AppText variant="caption" color={colors.brand}>
          {item.distanceM && item.distanceM >= 0.5
            ? t(item.forSquare ? "admin.photos.nearSquare" : "admin.photos.nearEdge", { m: Math.round(item.distanceM), acc: Math.round(item.gpsAccuracyM) })
            : t(item.forSquare ? "admin.photos.insideSquare" : "admin.photos.inside", { acc: Math.round(item.gpsAccuracyM) })}{" "}
          · {t("admin.photos.openMap")}
        </AppText>
      </Pressable>
      {error ? <Notice tone="warning" text={t("admin.person.failed")} /> : null}
      {!item.review && item.requestId ? (
        <ButtonRow>
          <Button label={t("admin.photos.reject")} kind="dangerQuiet" onPress={() => setRejecting(true)} disabled={busy} />
          <Button label={t("admin.photos.approve")} icon="gotIt" onPress={() => void review(true)} disabled={busy} />
        </ButtonRow>
      ) : null}
      <Sheet visible={rejecting} title={t("admin.photos.rejectTitle")} onClose={() => setRejecting(false)}>
        <TextField
          label={t("admin.photos.reason")}
          placeholder={t("admin.photos.reasonPlaceholder")}
          value={reason}
          onChangeText={setReason}
          maxLength={300}
          multiline
        />
        <ButtonRow>
          <Button
            label={t("admin.photos.sendReject")}
            kind="danger"
            onPress={() => {
              setRejecting(false);
              void review(false);
            }}
          />
        </ButtonRow>
        <ButtonRow>
          <Button label={t("common.goBack")} kind="quiet" onPress={() => setRejecting(false)} />
        </ButtonRow>
      </Sheet>
      <Pressable onPress={remove} disabled={busy} accessibilityRole="button" style={{ alignSelf: "flex-start", paddingVertical: space.xs }}>
        <AppText variant="caption" color={colors.warningText}>
          {t("admin.photos.delete")}
        </AppText>
      </Pressable>
    </Card>
  );
}

function ReportPhoto({ path, label, wide }: { path: string; label: string; wide: boolean }) {
  const photo = useQuery({ queryKey: ["photoUrl", path], queryFn: () => inspectionsRepo.photoUrl(path), staleTime: 50 * 60_000 });
  const style = { width: wide ? 300 : 220, aspectRatio: 4 / 3, borderRadius: radius.card, backgroundColor: colors.placeholder };
  return photo.data ? (
    <Image source={{ uri: photo.data }} style={style} contentFit="cover" accessibilityLabel={label} />
  ) : (
    <View style={style} />
  );
}
