// Admin: add a farm from a KML file.
//   1. Choose the .kml file (drawn in Google Earth / My Maps, or walked with SW Maps).
//   2. Check the parcels found, name the farm, pick the governorate and each parcel's crop.
//   3. Save: the farm, parcels and their 10 m satellite squares are made at once.
//      Then the cloud gets the real satellite pictures of the last 13 weeks by itself.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import { Card, ChoiceChips, Notice, TextField } from "@/components/Form";
import { colors, space } from "@/constants/theme";
import { tell } from "@/components/Popup";
import { HA_PER_FEDDAN } from "@/lib/geo";
import { adminRepo, type ImportProgress } from "./adminRepo";
import { parseKml, type KmlParcel } from "./kml";

const NOT_PLANTED = 0; // chip value for "no crop"

// Other words people write for a crop in a KML file (English names come from the database).
const SYNONYMS: Record<string, string[]> = {
  maize: ["corn", "ذرة"],
  clover: ["berseem", "برسيم"],
  "sugar beet": ["beet", "بنجر"],
  citrus: ["orange", "lemon", "موالح", "برتقال"],
  grass: ["lawn", "turf", "نجيل", "حشائش"],
  wheat: ["قمح"],
  rice: ["أرز", "ارز"],
  cotton: ["قطن"],
  potato: ["potatoes", "بطاطس"],
  onion: ["onions", "بصل"],
};

/** The crop the file names for this parcel (its crop field, description or name), if any. */
function guessCrop(texts: (string | null)[], crops: { id: number; nameEn: string; nameAr: string }[]): number | null {
  const hay = texts.filter(Boolean).join(" ").toLowerCase();
  if (!hay) return null;
  if (/\b(fallow|bare|not planted|no crop)\b|بور/.test(hay)) return NOT_PLANTED;
  for (const c of crops) {
    const words = [c.nameEn.toLowerCase(), c.nameAr, ...(SYNONYMS[c.nameEn.toLowerCase()] ?? [])];
    if (words.some((w) => w && hay.includes(w.toLowerCase()))) return c.id;
  }
  return null;
}

export function ImportFarmScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const governorates = useQuery({ queryKey: ["admin", "governorates"], queryFn: adminRepo.governorates });
  const crops = useQuery({ queryKey: ["admin", "crops"], queryFn: adminRepo.crops });

  const [kmlText, setKmlText] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parcels, setParcels] = useState<(KmlParcel & { cropId: number | null; cropFromFile: boolean })[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [farmName, setFarmName] = useState("");
  const [governorateId, setGovernorateId] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);

  const ar = i18n.language === "ar";
  const cropChoices = [
    { value: NOT_PLANTED, label: t("crop.none") },
    ...(crops.data ?? []).map((c) => ({ value: c.id, label: ar ? c.nameAr : c.nameEn })),
  ];

  const pickFile = async () => {
    setFileError(null);
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    if (/\.kmz$/i.test(asset.name)) {
      setFileError(t("admin.import.kmz"));
      return;
    }
    try {
      const text = asset.file ? await asset.file.text() : await (await fetch(asset.uri)).text();
      const parsed = parseKml(text);
      if (parsed.parcels.length === 0) {
        setFileError(t("admin.import.noShapes"));
        return;
      }
      setKmlText(text);
      setFileName(asset.name);
      setSkipped(parsed.skipped);
      // Each parcel gets the crop its file names; the rest the admin picks one by one.
      setParcels(
        parsed.parcels.map((p) => {
          const cropId = guessCrop([p.cropText, p.name], crops.data ?? []);
          return { ...p, cropId, cropFromFile: cropId !== null };
        }),
      );
      if (!farmName) setFarmName(parsed.docName ?? asset.name.replace(/\.kml$/i, ""));
    } catch {
      setFileError(t("admin.import.readFailed"));
    }
  };

  const setCrop = (index: number, cropId: number) =>
    setParcels((list) => list.map((p, i) => (i === index ? { ...p, cropId, cropFromFile: false } : p)));
  const rename = (index: number, name: string) => setParcels((list) => list.map((p, i) => (i === index ? { ...p, name } : p)));

  const names = parcels.map((p) => p.name.trim());
  const namesOk = names.every((n) => n.length > 0) && new Set(names).size === names.length;
  const cropsOk = parcels.every((p) => p.cropId !== null);
  const canSave =
    !!kmlText && parcels.length > 0 && farmName.trim().length > 0 && governorateId !== null && namesOk && cropsOk && !saving;

  const save = async () => {
    if (!kmlText || governorateId === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      await adminRepo.importFarm({
        kmlText,
        farmName,
        governorateId,
        parcels: parcels.map((p) => ({ ...p, name: p.name.trim(), cropId: p.cropId === NOT_PLANTED ? null : p.cropId })),
        onProgress: setProgress,
      });
      await queryClient.invalidateQueries();
      tell({ icon: "healthy", tone: "success", title: t("admin.import.savedTitle"), body: t("admin.import.savedBody", { count: parcels.length }) });
      if (router.canGoBack()) router.back();
      else router.replace("/admin/farms");
    } catch (e) {
      const msg = String((e as { message?: string })?.message ?? e);
      setSaveError(msg.includes("already exists") ? t("admin.import.exists") : msg.includes("too big") ? t("admin.import.tooBig") : t("admin.import.failed"));
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <FormScroll contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 48 }}>
      <Card>
        <AppText variant="section">{t("admin.import.step1")}</AppText>
        <AppText variant="secondary">{t("admin.import.fileHint")}</AppText>
        {fileName ? (
          <Notice tone="success" text={t("admin.import.found", { count: parcels.length, file: fileName })} />
        ) : null}
        {skipped > 0 ? <Notice text={t("admin.import.skipped", { count: skipped })} /> : null}
        {fileError ? <Notice tone="warning" text={fileError} /> : null}
        <View style={{ flexDirection: "row" }}>
          <Button label={fileName ? t("admin.import.otherFile") : t("admin.import.chooseFile")} icon="upload" kind={fileName ? "secondary" : "primary"} onPress={pickFile} />
        </View>
      </Card>

      {parcels.length > 0 ? (
        <>
          <Card>
            <AppText variant="section">{t("admin.import.step2")}</AppText>
            <TextField label={t("admin.import.farmName")} value={farmName} onChangeText={setFarmName} maxLength={80} />
            <ChoiceChips
              label={t("admin.import.governorate")}
              value={governorateId}
              onChange={setGovernorateId}
              choices={(governorates.data ?? []).map((g) => ({ value: g.id, label: ar ? g.nameAr : g.nameEn }))}
            />
            <AppText variant="caption">{t("admin.import.picturesHint")}</AppText>
          </Card>

          <Card>
            <AppText variant="section">{t("admin.import.step3", { count: parcels.length })}</AppText>
            {parcels.map((p, i) => (
              <View key={i} style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: i === 0 && parcels.length === 1 ? 0 : 1, borderTopColor: colors.border }}>
                <TextField label={t("admin.import.parcelName", { n: i + 1 })} value={p.name} onChangeText={(v) => rename(i, v)} maxLength={80} />
                <AppText variant="caption">{t("admin.farms.feddan", { value: (p.areaHa / HA_PER_FEDDAN).toFixed(2) })}</AppText>
                <ChoiceChips label={t("admin.import.crop")} value={p.cropId} onChange={(v) => setCrop(i, v)} choices={cropChoices} />
                {p.cropFromFile ? <AppText variant="caption">{t("admin.import.cropFromFile")}</AppText> : null}
              </View>
            ))}
            {!namesOk ? <Notice tone="warning" text={t("admin.import.namesNeeded")} /> : null}
            {!cropsOk ? <Notice text={t("admin.import.cropsNeeded")} /> : null}
          </Card>

          {saveError ? <Notice tone="warning" text={saveError} /> : null}
          {saving && progress ? (
            <Notice
              text={
                progress.step === "squares"
                  ? t("admin.import.progressSquares", { done: progress.done + 1, total: progress.total })
                    : t("admin.import.progressShapes")
              }
            />
          ) : null}
          <View style={{ flexDirection: "row" }}>
            <Button label={saving ? t("admin.saving") : t("admin.import.save")} icon="done" onPress={save} disabled={!canSave} />
          </View>
        </>
      ) : null}
    </FormScroll>
  );
}
