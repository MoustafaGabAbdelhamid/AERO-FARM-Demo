// Admin: one farm. Rename it, get its new satellite pictures, change a parcel's name or crop (its shape comes from the KML file),
// or delete the whole farm, for example to upload a corrected KML file again.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { LoadingScreen } from "@/components/Motion";
import { Button } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import { Card, ChoiceChips, EnglishNameField, Notice, TextField } from "@/components/Form";
import { CropIcon } from "@/components/CropIcon";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space, touch } from "@/constants/theme";
import { toCrop } from "@/features/fields/fieldsRepo";
import { confirmAction } from "@/lib/confirm";
import { shortDate } from "@/lib/dates";
import { localName } from "@/lib/i18n";
import { nameFixesRepo } from "@/lib/nameFixesRepo";
import { nameToEnglish, shown } from "@/lib/names";
import { adminRepo, jobActive, type ParcelRow } from "./adminRepo";

const NOTHING = 0; // "nothing planted" in the crop choices

export function AdminFarmScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels });
  const farm = farms.data?.find((f) => f.id === id);

  const [name, setName] = useState<string | null>(null); // null = not edited yet
  const [english, setEnglish] = useState<string | null>(null); // null = the app's own English
  const [message, setMessage] = useState<{ tone: "warning" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  // The cloud gets the pictures by itself; while it does, look every few seconds how far it is.
  const job = useQuery({
    queryKey: ["admin", "pictureJob", id],
    queryFn: () => adminRepo.pictureJob(id),
    refetchInterval: (q) => (jobActive(q.state.data) ? 5000 : false),
  });
  const reading = jobActive(job.data);
  const wasReading = useRef(false);
  useEffect(() => {
    // Just finished: the farm's new results replace the ones on the screens.
    if (wasReading.current && !reading) void queryClient.invalidateQueries({ queryKey: ["fields"] });
    wasReading.current = reading;
  }, [reading, queryClient]);

  if (farms.isPending) return <LoadingScreen />;
  if (!farm) return <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin"] });
    await queryClient.invalidateQueries({ queryKey: ["fields"] });
  };
  const farmName = name ?? farm.name;
  const farmEnglish = english ?? nameToEnglish(farmName);

  const saveName = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (farmName.trim() !== farm.name) await adminRepo.renameFarm(id, farmName);
      await nameFixesRepo.save(farmName, farmEnglish);
      await refresh();
      setName(null);
      setEnglish(null);
      setMessage({ tone: "success", text: t("admin.saved") });
    } catch (e) {
      setMessage({ tone: "warning", text: String((e as { code?: string })?.code) === "23505" ? t("admin.farm.nameTaken") : t("admin.person.failed") });
    } finally {
      setBusy(false);
    }
  };

  const getPictures = async () => {
    setMessage(null);
    try {
      await adminRepo.askForPictures(id);
      await job.refetch();
    } catch {
      setMessage({ tone: "warning", text: t("admin.farm.picturesFailed") });
    }
  };

  const remove = () =>
    confirmAction(
      t("admin.farm.delete"),
      t("admin.farm.deleteConfirm", { name: farm.name, count: farm.parcelCount }),
      t("admin.farm.delete"),
      t("account.cancel"),
      () =>
        void (async () => {
          setMessage(null);
          setDeleting(0);
          try {
            await adminRepo.deleteFarm(id, setDeleting);
            await refresh();
            if (router.canGoBack()) router.back();
            else router.replace("/admin/farms");
          } catch {
            setDeleting(null);
            setMessage({ tone: "warning", text: t("admin.farm.deleteFailed") });
          }
        })(),
    );

  const list = (parcels.data ?? [])
    .filter((p) => p.farmId === id)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  return (
    <>
      <Stack.Screen options={{ title: shown(farm.name) }} />
      <FormScroll contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 48 }}>
        <AppText variant="secondary">
          {localName(farm.governorate, farm.governorateAr)} · {t("admin.farms.parcels", { count: farm.parcelCount })} · {t("admin.farms.feddan", { value: farm.areaFeddan.toFixed(1) })}
        </AppText>
        {message ? <Notice tone={message.tone} text={message.text} /> : null}

        <Card>
          <TextField label={t("admin.farm.name")} value={farmName} onChangeText={setName} maxLength={80} />
          <EnglishNameField value={farmEnglish} onChangeText={setEnglish} />
          <View style={{ flexDirection: "row" }}>
            <Button
              label={t("admin.save")}
              icon="done"
              onPress={() => void saveName()}
              disabled={busy || farmName.trim().length < 2 || (farmName.trim() === farm.name && english === null)}
            />
          </View>
        </Card>

        <Card>
          <AppText variant="section">{t("admin.farm.pictures")}</AppText>
          <AppText variant="secondary">{t("admin.farm.picturesHint")}</AppText>
          {reading && job.data ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <ActivityIndicator color={colors.brand} />
              <AppText variant="secondary" style={{ flex: 1 }}>
                {job.data.total > 0
                  ? t("admin.farm.picturesReading", { done: Math.min(job.data.done + 1, job.data.total), total: job.data.total })
                  : t("admin.farm.picturesWaiting")}
              </AppText>
            </View>
          ) : (
            <>
              {job.data?.state === "failed" ? (
                <Notice tone="warning" text={t("admin.farm.picturesGaveUp")} />
              ) : job.data?.finishedAt ? (
                <AppText variant="caption">
                  {`${t("admin.farm.picturesChecked", { date: shortDate(job.data.finishedAt.slice(0, 10), 0, i18n.language) })} ${
                    job.data.newWeeks ? t("admin.farm.picturesNew", { count: job.data.newWeeks }) : t("admin.farm.picturesNone")
                  }`}
                </AppText>
              ) : null}
              <View style={{ flexDirection: "row" }}>
                <Button label={t("admin.farm.picturesGet")} icon="refresh" onPress={() => void getPictures()} disabled={deleting !== null} />
              </View>
            </>
          )}
        </Card>

        <Card>
          <AppText variant="section">{t("admin.farm.parcels")}</AppText>
          <AppText variant="caption">{t("admin.farm.parcelsHint")}</AppText>
          {list.map((p) => (
            <ParcelRowEditor key={p.id} parcel={p} onSaved={refresh} />
          ))}
        </Card>

        <Card borderColor={colors.warningText}>
          <AppText variant="section">{t("admin.farm.delete")}</AppText>
          <AppText variant="secondary">{t("admin.farm.deleteHint")}</AppText>
          {deleting !== null ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <ActivityIndicator color={colors.warningText} />
              <AppText variant="secondary">{t("admin.farm.deleting", { n: deleting })}</AppText>
            </View>
          ) : (
            <View style={{ flexDirection: "row" }}>
              <Button label={t("admin.farm.delete")} icon="remove" kind="secondary" onPress={remove} />
            </View>
          )}
        </Card>
      </FormScroll>
    </>
  );
}

function ParcelRowEditor({ parcel, onSaved }: { parcel: ParcelRow; onSaved: () => Promise<void> }) {
  const { t } = useTranslation();
  const crops = useQuery({ queryKey: ["admin", "crops"], queryFn: adminRepo.crops, staleTime: Infinity });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(parcel.name);
  const [english, setEnglish] = useState<string | null>(null); // null = the app's own English
  const shownEnglish = english ?? nameToEnglish(name);
  const [cropId, setCropId] = useState<number>(parcel.cropId ?? NOTHING);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const crop = toCrop(parcel.cropEn);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminRepo.updateParcel(parcel.id, { name, cropId: cropId === NOTHING ? null : cropId });
      await nameFixesRepo.save(name, shownEnglish);
      setEnglish(null);
      await onSaved();
      setOpen(false);
    } catch (e) {
      setError(String((e as { code?: string })?.code) === "23505" ? t("admin.farm.parcelNameTaken") : t("admin.person.failed"));
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t("admin.farm.editParcel", { name: parcel.name })}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
          minHeight: touch.min,
          paddingHorizontal: space.sm,
          borderRadius: radius.card,
          backgroundColor: pressed ? colors.pressed : "transparent",
        })}
      >
        <CropIcon crop={crop} size={20} />
        <View style={{ flex: 1 }}>
          <AppText variant="body">{parcel.name}</AppText>
          <AppText variant="caption">
            {parcel.cropEn ? t(`crop.${crop}`, { defaultValue: parcel.cropEn }) : t("crop.none")} · {t("admin.farms.feddan", { value: parcel.areaFeddan.toFixed(1) })}
          </AppText>
        </View>
        <Icon name="forward" size={18} color={colors.textSecondary} />
      </Pressable>
    );

  return (
    <View style={{ gap: space.sm, padding: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border }}>
      <TextField label={t("admin.farm.parcelName")} value={name} onChangeText={setName} maxLength={80} />
      <EnglishNameField value={shownEnglish} onChangeText={setEnglish} />
      <ChoiceChips
        label={t("admin.farm.crop")}
        value={cropId}
        onChange={setCropId}
        choices={[
          ...(crops.data ?? []).map((c) => ({ value: c.id, label: t(`crop.${toCrop(c.nameEn)}`, { defaultValue: localName(c.nameEn, c.nameAr) }) })),
          { value: NOTHING, label: t("crop.none") },
        ]}
      />
      {error ? <Notice tone="warning" text={error} /> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Button label={t("admin.save")} icon="done" onPress={() => void save()} disabled={busy || name.trim().length < 1} />
        <Button
          label={t("account.cancel")}
          icon="close"
          kind="secondary"
          onPress={() => {
            setOpen(false);
            setName(parcel.name);
            setEnglish(null);
            setCropId(parcel.cropId ?? NOTHING);
          }}
        />
      </View>
    </View>
  );
}
