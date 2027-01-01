// Admin: one shape from a KML file, as the new border of a parcel or as one more parcel of a farm. The map
// shows the old and the new border, and the page says what will change before anything is saved.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { CropField, CropSheet, NOTHING_PLANTED } from "@/components/CropSheet";
import { ChoiceChips, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Icon, type IconName } from "@/components/Icon";
import { Banner } from "@/components/Label";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { useCrops } from "@/features/inspector/hooks";
import { errorCode } from "@/features/inspector/inspectionsRepo";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { shown } from "@/lib/names";
import { adminRepo } from "./adminRepo";
import type { KmlParcel } from "./kml";
import { pickKml, ringsOf, type Picked } from "./pickKml";
import { useColors } from "@/lib/settings";

export function BorderScreen({ farmId, parcelId }: { farmId: string; parcelId?: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const fields = useFields();
  const crops = useCrops().data ?? [];
  const [file, setFile] = useState<Picked | null>(null);
  const [index, setIndex] = useState(0);
  const [name, setName] = useState("");
  const [cropId, setCropId] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shapes = file?.result.parcels ?? [];
  const shape: KmlParcel | undefined = shapes[index];
  const check = useQuery({
    queryKey: ["admin", "borderCheck", farmId, parcelId ?? null, shape?.geometry],
    enabled: !!shape,
    gcTime: 0,
    queryFn: () => adminRepo.checkBorder(farmId, parcelId ?? null, shape!.geometry),
  });
  if (fields.isPending) return <LoadingScreen map />;
  if (fields.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void fields.refetch()} />;
  const here = fields.data.filter((f) => f.farmId === farmId);
  const parcel = here.find((f) => f.id === parcelId);
  if (here.length === 0 || (parcelId && !parcel)) return <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;

  const choose = async () => {
    setError(null);
    const picked = await pickKml();
    if (!picked) return;
    if ("error" in picked) return setError(t(`admin.import.${picked.error}`));
    // A file of the whole farm: the shape with the parcel's own name is the one.
    const same = picked.result.parcels.findIndex((p) => parcel && parcel.name.includes(p.name.trim()));
    setFile(picked);
    setIndex(Math.max(0, same));
    if (!parcelId) setName(picked.result.parcels[0].name);
  };
  const save = async () => {
    if (!shape) return;
    setBusy(true);
    setError(null);
    try {
      if (parcelId) await adminRepo.changeBorder(parcelId, shape.geometry);
      else await adminRepo.addParcel(farmId, name, cropId === NOTHING_PLANTED ? null : cropId, shape.geometry);
      showToast({ text: t(parcelId ? "admin.border.done" : "admin.border.added") });
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: "/admin/farm", params: { id: farmId } });
      for (const key of ["admin", "fields", "requests"]) await queryClient.invalidateQueries({ queryKey: [key] });
    } catch (e) {
      const word = errorCode(e);
      setError(t(word === "too_small" ? "admin.border.tooSmall" : word === "exists" ? "admin.farm.parcelNameTaken" : word === "bad_shape" ? "admin.import.tooBig" : "admin.person.failed"));
      setBusy(false);
    }
  };
  const c = check.data;
  const shownParcels = shape
    ? [
        ...here.filter((f) => !parcelId || f.id === parcelId).map((f) => ({ id: f.id, name: parcelId ? t("admin.border.old") : f.name, boundary: f.boundary, status: "noData" as const, outlineOnly: true })),
        ...ringsOf(shape).map((boundary, i) => ({ id: `new-${i}`, name: t("admin.border.new"), boundary, status: "healthy" as const })),
      ]
    : here.map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: "noData" as const, outlineOnly: f.id !== parcelId }));
  const choices = [...crops, { id: NOTHING_PLANTED, crop: "none" as const, nameEn: "", nameAr: "" }];

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: parcel ? t("admin.border.title") : t("admin.border.addTitle") }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <AppText variant="secondary">{parcel ? `${parcel.name} · ${parcel.farmName}` : here[0].farmName}</AppText>
        <View style={{ height: 320, borderRadius: radius.card, overflow: "hidden" }}>
          <FarmMap key={`${file?.name}-${index}`} parcels={shownParcels} />
        </View>
        {!shape ? <AppText variant="secondary">{t(parcelId ? "admin.border.hint" : "admin.border.addHint")}</AppText> : null}
        {shapes.length > 1 ? (
          <ChoiceChips
            label={t("admin.border.which", { count: shapes.length })}
            value={index}
            onChange={(i) => {
              setIndex(i);
              if (!parcelId) setName(shapes[i].name);
            }}
            choices={shapes.slice(0, 40).map((p, i) => ({ value: i, label: p.name }))}
          />
        ) : null}
        {shape && !parcelId ? (
          <>
            <TextField label={t("admin.farm.parcelName")} value={name} onChangeText={setName} maxLength={80} />
            <CropField label={t("admin.farm.recordedCrop")} crops={choices} value={cropId} placeholder={t("inspect.chooseCrop")} onPress={() => setPicking(true)} />
          </>
        ) : null}
        {c ? (
          <View style={{ gap: space.md }}>
            <Line icon="fields" text={t("admin.farms.feddan", { value: c.areaFeddan.toFixed(1) })} />
            {parcelId ? <Line icon="healthy" text={t("admin.border.stays")} /> : null}
            {c.cancelled > 0 ? <Line icon="close" text={t("admin.border.cancelled", { count: c.cancelled })} /> : null}
            <Line icon="refresh" text={t("admin.border.again")} />
            {c.covers.length > 0 ? <Banner tone="warning" title={t("admin.border.covers", { names: c.covers.map(shown).join(", ") })} /> : null}
            {c.farAway ? <Banner tone="warning" title={t("admin.border.far")} /> : null}
          </View>
        ) : check.isError ? (
          <Banner tone="danger" title={t("admin.import.tooBig")} />
        ) : null}
        {error ? <Banner tone="danger" title={error} /> : null}
      </FormScroll>
      <BottomBar>
        <Button label={t(file ? "admin.import.otherFile" : "admin.import.chooseFile")} icon="upload" kind={file ? "secondary" : "primary"} onPress={() => void choose()} disabled={busy} />
        {shape ? <Button label={t(parcelId ? "admin.border.use" : "admin.border.add")} onPress={() => void save()} disabled={busy || !c || (!parcelId && (!name.trim() || cropId === null))} /> : null}
      </BottomBar>
      <CropSheet
        visible={picking}
        title={t("admin.farm.whichCrop")}
        crops={choices}
        value={cropId}
        onClose={() => setPicking(false)}
        onPick={(crop) => {
          setCropId(crop);
          setPicking(false);
        }}
      />
    </View>
  );
}

const Line = ({ icon, text }: { icon: IconName; text: string }) => {
  const colors = useColors();
  return (
  <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
    <Icon name={icon} size={22} color={colors.brand} />
    <AppText variant="body" style={{ flex: 1 }}>
      {text}
    </AppText>
  </View>
);
};
