// Admin: one farm: its map, its satellite pictures, its parcels (tap one to change its name or crop), its
// name, and deleting it, for example to upload a corrected KML file again.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { EnglishNameField, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Card, Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { ParcelPicture } from "@/components/ParcelPicture";
import { askFirst, Sheet, showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { colors, space } from "@/constants/theme";
import { toCrop } from "@/features/fields/fieldsRepo";
import { useFields } from "@/features/fields/hooks";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { shortDate } from "@/lib/dates";
import { localName } from "@/lib/i18n";
import { nameFixesRepo } from "@/lib/nameFixesRepo";
import { nameToEnglish, shown } from "@/lib/names";
import { adminRepo, jobActive, type FarmRow } from "./adminRepo";

export function AdminFarmScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels });
  const fields = (useFields().data ?? []).filter((f) => f.farmId === id);
  const farm = farms.data?.find((f) => f.id === id);
  const [naming, setNaming] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  if (farms.isPending) return <LoadingScreen map />;
  if (farms.isError)
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void farms.refetch()} />;
  if (!farm) return <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin"] });
    await queryClient.invalidateQueries({ queryKey: ["fields"] });
  };
  const remove = () =>
    askFirst({
      tone: "danger",
      icon: "remove",
      title: t("admin.farm.delete"),
      body: t("admin.farm.deleteConfirm", { name: farm.name, count: farm.parcelCount }),
      yes: t("admin.farm.delete"),
      onYes: () =>
        void (async () => {
          setFailed(false);
          setDeleting(0);
          try {
            await adminRepo.deleteFarm(id, setDeleting);
            await refresh();
            if (router.canGoBack()) router.back();
            else router.replace("/farms");
          } catch {
            setDeleting(null);
            setFailed(true);
          }
        })(),
    });

  const list = (parcels.data ?? []).filter((p) => p.farmId === id).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(farm.name) }} />
      <FormScroll contentContainerStyle={{ paddingBottom: 48 }}>
        {fields.length > 0 ? (
          <View style={{ height: 260 }}>
            {/* Only the borders: results are for moderators and farm owners. */}
            <FarmMap parcels={fields.map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: "noData", outlineOnly: true }))} onPressParcel={(p) => router.push({ pathname: "/admin/parcel", params: { id: p } })} />
          </View>
        ) : null}
        <View style={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
          <View style={{ gap: 2 }}>
            <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26, lineHeight: 38 }}>
              {farm.name}
            </AppText>
            <AppText variant="secondary">
              {[localName(farm.governorate, farm.governorateAr), t("admin.farms.parcels", { count: farm.parcelCount }), t("admin.farms.feddan", { value: farm.areaFeddan.toFixed(1) })].join(" · ")}
            </AppText>
          </View>
          <Button label={t("admin.farm.editName")} icon="manage" kind="soft" small inline onPress={() => setNaming(true)} />

          <Pictures farmId={id} disabled={deleting !== null} />

          <View style={{ gap: space.md }}>
            <AppText variant="section" accessibilityRole="header">
              {t("admin.farm.parcels")}
            </AppText>
            <AppText variant="caption">{t("admin.farm.parcelsHint")}</AppText>
            <List>
              {list.map((p) => {
                const crop = toCrop(p.cropEn);
                const field = fields.find((f) => f.id === p.id);
                return (
                  <ListRow
                    key={p.id}
                    title={p.name}
                    sub={`${p.cropEn ? t(`crop.${crop}`, { defaultValue: p.cropEn }) : t("crop.none")} · ${t("admin.farms.feddan", { value: p.areaFeddan.toFixed(1) })}`}
                    lead={field ? <ParcelPicture field={field} size={48} plain /> : <Lead icon="fields" tone="plain" size={48} />}
                    onPress={() => router.push({ pathname: "/admin/parcel", params: { id: p.id } })}
                  />
                );
              })}
            </List>
          </View>

          {failed ? <Banner tone="danger" title={t("admin.farm.deleteFailed")} /> : null}
          <View style={{ gap: space.sm }}>
            {deleting !== null ? (
              <Working text={t("admin.farm.deleting", { n: deleting })} />
            ) : (
              <Button label={t("admin.farm.delete")} icon="remove" kind="dangerQuiet" small inline onPress={remove} />
            )}
            <AppText variant="caption">{t("admin.farm.deleteHint")}</AppText>
          </View>
        </View>
      </FormScroll>
      {naming ? <NameSheet farm={farm} onClose={() => setNaming(false)} onSaved={refresh} /> : null}
    </View>
  );
}

const Working = ({ text }: { text: string }) => (
  <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
    <ActivityIndicator color={colors.brand} />
    <AppText variant="secondary" style={{ flex: 1 }}>
      {text}
    </AppText>
  </View>
);

/** The satellite pictures: the cloud gets them by itself; the admin can ask for a check now. */
function Pictures({ farmId, disabled }: { farmId: string; disabled: boolean }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  // While the cloud reads, look every few seconds how far it is.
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
            <Button label={t("admin.farm.picturesGet")} icon="refresh" kind="secondary" small onPress={() => void ask()} disabled={disabled} />
          </ButtonRow>
        </>
      )}
    </Card>
  );
}

function NameSheet({ farm, onClose, onSaved }: { farm: FarmRow; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t } = useTranslation();
  const [name, setName] = useState(farm.name);
  const [english, setEnglish] = useState<string | null>(null); // null = the app's own English
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownEnglish = english ?? nameToEnglish(name);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (name.trim() !== farm.name) await adminRepo.renameFarm(farm.id, name);
      await nameFixesRepo.save(name, shownEnglish);
      await onSaved();
      showToast({ text: t("admin.saved") });
      onClose();
    } catch (e) {
      setError(String((e as { code?: string })?.code) === "23505" ? t("admin.farm.nameTaken") : t("admin.person.failed"));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={t("admin.farm.editName")} onClose={onClose}>
      <TextField label={t("admin.farm.name")} value={name} onChangeText={setName} maxLength={80} error={error} />
      <EnglishNameField value={shownEnglish} onChangeText={setEnglish} />
      <ButtonRow>
        <Button label={busy ? t("admin.saving") : t("admin.save")} onPress={() => void save()} disabled={busy || name.trim().length < 2 || (name.trim() === farm.name && english === null)} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}
