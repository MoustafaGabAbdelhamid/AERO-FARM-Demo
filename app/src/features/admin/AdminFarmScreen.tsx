// Admin: one farm: its map, its satellite pictures, its parcels (tap one to change its name or crop), its
// name, and archiving it. An archived farm keeps everything, is seen only by the admin, and can come back.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { EnglishNameField, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner, Tag } from "@/components/Label";
import { Card, Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { ParcelPicture } from "@/components/ParcelPicture";
import { askFirst, Sheet, showToast, tell } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { toCrop } from "@/features/fields/fieldsRepo";
import { useFields } from "@/features/fields/hooks";
import { errorCode } from "@/features/inspector/inspectionsRepo";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { useParcelOwners } from "@/features/moderator/useParcelOwners";
import { shortDate } from "@/lib/dates";
import { localName } from "@/lib/i18n";
import { guessEnglish, shown } from "@/lib/names";
import { adminRepo, jobActive, type FarmRow } from "./adminRepo";
import { FarmAccess, FarmFile } from "./FarmAccess";
import { useColors } from "@/lib/settings";

export function AdminFarmScreen({ id }: { id: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels });
  const fields = (useFields().data ?? []).filter((f) => f.farmId === id);
  const farm = farms.data?.find((f) => f.id === id);
  const owners = useParcelOwners(id).data;
  const [naming, setNaming] = useState(false);
  const problems = useQuery({ queryKey: ["admin", "problems", id], queryFn: () => adminRepo.problems(id), enabled: !!farm && !farm.archivedAt, refetchInterval: 60_000 }).data;

  if (farms.isPending) return <LoadingScreen map />;
  if (farms.isError)
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void farms.refetch()} />;
  if (!farm) return <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin"] });
    await queryClient.invalidateQueries({ queryKey: ["fields"] });
  };
  const archive = async () => {
    const info = await adminRepo.archiveInfo(id).catch(() => null);
    if (!info) return tell({ tone: "danger", icon: "critical", title: t("admin.person.failed") });
    const kept = [t("admin.archive.people", { count: info.people }), t("admin.archive.reports", { count: info.reports }), ...(info.openRequests > 0 ? [t("admin.archive.requests", { count: info.openRequests })] : [])];
    askFirst({
      tone: "warning",
      icon: "archive",
      title: t("admin.archive.title", { name: shown(farm.name) }),
      body: `${kept.map((line) => `• ${line}`).join("\n")}\n\n${t("admin.archive.canReturn")}`,
      yes: t("admin.archive.yes"),
      onYes: () =>
        void adminRepo.archiveFarm(id).then(
          async () => {
            showToast({ text: t("admin.archive.done") });
            if (router.canGoBack()) router.back();
            else router.replace("/farms");
            await refresh();
            for (const key of ["requests", "inspections"]) await queryClient.invalidateQueries({ queryKey: [key] });
          },
          () => tell({ tone: "danger", icon: "critical", title: t("admin.person.failed") }),
        ),
    });
  };
  if (farm.archivedAt) return <Archived farm={farm} onBack={refresh} />;

  const list = (parcels.data ?? []).filter((p) => p.farmId === id).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(farm.name) }} />
      <FormScroll contentContainerStyle={{ paddingBottom: 48 }}>
        {fields.length > 0 ? (
          <View style={{ height: 260 }}>
            {/* Only the borders: results are for moderators and farm owners. */}
            <FarmMap farmId={id} parcels={fields.map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: "noData", outlineOnly: true }))} onPressParcel={(p) => router.push({ pathname: "/admin/parcel", params: { id: p } })} />
          </View>
        ) : null}
        <View style={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
          <View style={{ gap: 2 }}>
            <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
              {farm.name}
            </AppText>
            <AppText variant="secondary">
              {[localName(farm.governorate, farm.governorateAr), t("admin.farms.parcels", { count: farm.parcelCount }), t("admin.farms.feddan", { value: farm.areaFeddan.toFixed(1) })].join(" · ")}
            </AppText>
          </View>
          <Button label={t("admin.farm.editName")} icon="manage" kind="soft" small inline onPress={() => setNaming(true)} />

          <Pictures farmId={id} silent={!!problems?.silent} />
          <FarmAccess farmId={id} />

          <View style={{ gap: space.md }}>
            <AppText variant="section" accessibilityRole="header">
              {t("admin.farm.parcels")}
            </AppText>
            <AppText variant="caption">{t("admin.farm.parcelsHint")}</AppText>
            <List>
              {list.map((p) => {
                const crop = toCrop(p.cropEn);
                const field = fields.find((f) => f.id === p.id);
                const noOwner = !!owners && !owners.has(p.id);
                const why = problems?.parcels.find((x) => x.id === p.id)?.why;
                return (
                  <ListRow
                    key={p.id}
                    title={p.name}
                    sub={`${p.cropEn ? t(`crop.${crop}`, { defaultValue: p.cropEn }) : t("crop.none")} · ${t("admin.farms.feddan", { value: p.areaFeddan.toFixed(1) })}`}
                    labels={why || noOwner ? <>{noOwner ? <Tag text={t("moderator.noOwner")} tone="warning" icon="account" /> : null}{why ? <Tag text={t(`admin.problem.${why}`)} tone={why === "too_small" ? "danger" : "plain"} icon={why === "clouds" ? "noData" : "info"} /> : null}</> : undefined}
                    lead={field ? <ParcelPicture field={field} size={48} plain /> : <Lead icon="fields" tone="plain" size={48} />}
                    onPress={() => router.push({ pathname: "/admin/parcel", params: { id: p.id } })}
                  />
                );
              })}
            </List>
            <Button label={t("admin.border.addTitle")} icon="add" kind="soft" small inline onPress={() => router.push({ pathname: "/admin/border", params: { farm: id } })} />
          </View>

          <FarmFile farm={farm} />
          <Button label={t("admin.archive.open")} icon="archive" kind="dangerQuiet" small inline onPress={() => void archive()} />
        </View>
      </FormScroll>
      {naming ? <NameSheet farm={farm} onClose={() => setNaming(false)} onSaved={refresh} /> : null}
    </View>
  );
}

/** An archived farm: kept as it was, seen only by the admin. It can come back, with a new name if its own is used now. */
function Archived({ farm, onBack }: { farm: FarmRow; onBack: () => Promise<void> }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const info = useQuery({ queryKey: ["admin", "archiveInfo", farm.id], queryFn: () => adminRepo.archiveInfo(farm.id) });
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const taken = info.data?.nameTaken ?? false;
  const bringBack = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminRepo.restoreFarm(farm.id, taken ? name : undefined);
      showToast({ text: t("admin.archive.back") });
      await onBack();
    } catch (e) {
      setError(errorCode(e) === "exists" ? t("admin.farm.nameTaken") : t("admin.person.failed"));
      await info.refetch();
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(farm.name) }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
          {farm.name}
        </AppText>
        <Banner tone="plain" icon="archive" title={t("admin.archive.since", { date: shortDate((farm.archivedAt ?? "").slice(0, 10), 0, i18n.language) })} body={t("admin.archive.keeps", { count: info.data?.reports ?? 0 })} />
        {taken ? (
          <>
            <Banner tone="warning" title={t("admin.archive.nameUsed")} body={t("admin.archive.nameUsedBody")} />
            <TextField label={t("admin.archive.newName")} value={name} onChangeText={setName} maxLength={80} />
          </>
        ) : null}
        {error ? <Banner tone="danger" title={error} /> : null}
        <Button label={t("admin.archive.bringBack")} onPress={() => void bringBack()} disabled={busy || info.isPending || (taken && name.trim().length < 2)} inline />
      </FormScroll>
    </View>
  );
}

const Working = ({ text }: { text: string }) => {
  const colors = useColors();
  return (
  <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
    <ActivityIndicator color={colors.brand} />
    <AppText variant="secondary" style={{ flex: 1 }}>
      {text}
    </AppText>
  </View>
);
};

/** The satellite pictures: the backend gets them by itself; the admin can ask for a check now. */
function Pictures({ farmId, silent }: { farmId: string; silent: boolean }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  // While the backend reads, look every few seconds how far it is.
  const job = useQuery({
    queryKey: ["admin", "pictureJob", farmId],
    queryFn: () => adminRepo.pictureJob(farmId),
    refetchInterval: (q) => (jobActive(q.state.data) ? 5000 : false),
  });
  const reading = jobActive(job.data);
  const wasReading = useRef(false);
  useEffect(() => {
    // Just finished: the farm's new results replace the ones on the screens.
    if (wasReading.current && !reading) void queryClient.invalidateQueries({ queryKey: ["fields"] });
    wasReading.current = reading;
  }, [reading, queryClient]);

  const ask = async () => {
    setFailed(false);
    try {
      await adminRepo.askForPictures(farmId);
      await job.refetch();
    } catch {
      setFailed(true);
    }
  };
  return (
    <Card>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.farm.pictures")}
      </AppText>
      <AppText variant="secondary">{t("admin.farm.picturesHint")}</AppText>
      {silent ? <Banner tone="warning" title={t("admin.problem.silent")} body={t("admin.problem.silentBody")} /> : null}
      {reading && job.data ? (
        <Working text={job.data.total > 0 ? t("admin.farm.picturesReading", { done: Math.min(job.data.done + 1, job.data.total), total: job.data.total }) : t("admin.farm.picturesWaiting")} />
      ) : (
        <>
          {job.data?.state === "failed" ? (
            <Banner tone="warning" title={t("admin.farm.picturesGaveUp")} />
          ) : job.data?.finishedAt ? (
            <AppText variant="caption">
              {`${t("admin.farm.picturesChecked", { date: shortDate(job.data.finishedAt.slice(0, 10), 0, i18n.language) })} ${
                job.data.newWeeks ? t("admin.farm.picturesNew", { count: job.data.newWeeks }) : t("admin.farm.picturesNone")
              }`}
            </AppText>
          ) : null}
          {failed ? <Banner tone="danger" title={t("admin.farm.picturesFailed")} /> : null}
          <ButtonRow>
            <Button label={t("admin.farm.picturesGet")} icon="refresh" kind="secondary" small onPress={() => void ask()} />
          </ButtonRow>
        </>
      )}
    </Card>
  );
}

function NameSheet({ farm, onClose, onSaved }: { farm: FarmRow; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t } = useTranslation();
  const [name, setName] = useState(farm.nameAr);
  const [english, setEnglish] = useState(farm.nameEn); // null = the app's own English
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownEnglish = english ?? guessEnglish(name);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminRepo.renameFarm(farm, name, shownEnglish);
      await onSaved();
      showToast({ text: t("admin.saved") });
      onClose();
    } catch (e) {
      setError(errorCode(e) === "exists" ? t("admin.farm.nameTaken") : t("admin.person.failed"));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={t("admin.farm.editName")} onClose={onClose}>
      <TextField label={t("admin.farm.name")} value={name} onChangeText={setName} maxLength={80} error={error} />
      <EnglishNameField value={shownEnglish} onChangeText={setEnglish} />
      <ButtonRow>
        <Button label={busy ? t("admin.saving") : t("admin.save")} onPress={() => void save()} disabled={busy || name.trim().length < 2 || (name.trim() === farm.nameAr && english === farm.nameEn)} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}
