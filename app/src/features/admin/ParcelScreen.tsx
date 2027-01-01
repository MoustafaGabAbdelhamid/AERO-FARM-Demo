// Admin: one parcel's name and recorded crop. Its border comes from the KML file.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { CropField, CropSheet, NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import { EnglishNameField, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { useCrops } from "@/features/inspector/hooks";
import { errorCode } from "@/features/inspector/inspectionsRepo";
import { guessEnglish, shown } from "@/lib/names";
import { adminRepo, type ParcelRow } from "./adminRepo";
import { useColors } from "@/lib/settings";

export function ParcelScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels });
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const parcel = parcels.data?.find((p) => p.id === id);
  if (parcels.isPending) return <LoadingScreen />;
  if (parcels.isError)
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void parcels.refetch()} />;
  if (!parcel) return <StateMessage icon="notFound" title="" body={t("farms.notFound")} />;
  return <ParcelForm parcel={parcel} farmName={farms.data?.find((f) => f.id === parcel.farmId)?.name ?? ""} />;
}

function ParcelForm({ parcel, farmName }: { parcel: ParcelRow; farmName: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const crops = useCrops().data ?? [];
  const nameOf = useCropName();
  const [name, setName] = useState(parcel.nameAr);
  const [english, setEnglish] = useState(parcel.nameEn); // null = the app's own English
  const [cropId, setCropId] = useState(parcel.cropId ?? NOTHING_PLANTED);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const shownEnglish = english ?? guessEnglish(name);
  const choices = [...crops, { id: NOTHING_PLANTED, crop: "none" as const, nameEn: "", nameAr: "" }];
  const changed = name.trim() !== parcel.nameAr || english !== parcel.nameEn || cropId !== (parcel.cropId ?? NOTHING_PLANTED);

  const save = async () => {
    setBusy(true);
    setNameError(null);
    setFailed(false);
    try {
      const { result, how } = await adminRepo.updateParcel(parcel, { name, english: shownEnglish, cropId: cropId === NOTHING_PLANTED ? null : cropId });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      await queryClient.invalidateQueries({ queryKey: ["fields"] });
      showToast({ text: how === "queued" ? t("queue.kept") : result ? t(`admin.crop.${result}`, { crop: nameOf(crops, cropId) }) : t("admin.saved") });
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: "/admin/farm", params: { id: parcel.farmId } });
    } catch (e) {
      if (errorCode(e) === "changed") return router.push("/waiting"); // somebody else was faster: choose one
      if (errorCode(e) === "exists") setNameError(t("admin.farm.parcelNameTaken"));
      else setFailed(true);
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(parcel.name) }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <AppText variant="secondary">{`${farmName} · ${t("admin.farms.feddan", { value: parcel.areaFeddan.toFixed(1) })}`}</AppText>
        <TextField label={t("admin.farm.parcelName")} value={name} onChangeText={setName} maxLength={80} error={nameError} />
        <EnglishNameField value={shownEnglish} onChangeText={setEnglish} />
        <CropField label={t("admin.farm.recordedCrop")} crops={choices} value={cropId} placeholder={t("inspect.chooseCrop")} onPress={() => setPicking(true)} />
        <List>
          <ListRow title={t("admin.border.title")} sub={t("admin.border.fromKml")} lead={<Lead icon="fields" />} onPress={() => router.push({ pathname: "/admin/border", params: { farm: parcel.farmId, parcel: parcel.id } })} />
        </List>
        {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      </FormScroll>
      <BottomBar>
        <Button label={busy ? t("admin.saving") : t("admin.save")} onPress={() => void save()} disabled={busy || !changed || !name.trim()} />
      </BottomBar>
      <CropSheet
        visible={picking}
        title={t("admin.farm.whichCrop")}
        crops={choices}
        value={cropId}
        onClose={() => setPicking(false)}
        onPick={(c) => {
          setCropId(c);
          setPicking(false);
        }}
      />
    </View>
  );
}
