// Admin: add a farm from a KML file, in three steps.
//   1. Choose the .kml file (drawn in Google Earth / My Maps, or walked with SW Maps), the name and place.
//   2. Check the borders on a map.
//   3. Check each parcel's name and crop, and save: the farm, its parcels and their 10 m squares are made
//      at once. Then the backend gets the real satellite pictures of the last 13 weeks by itself.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { CropField, CropSheet, NOTHING_PLANTED } from "@/components/CropSheet";
import { TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Icon } from "@/components/Icon";
import { Banner } from "@/components/Label";
import { Card } from "@/components/List";
import { PickField } from "@/components/PickField";
import { tell } from "@/components/Popup";
import { colors, radius, space } from "@/constants/theme";
import { useCrops } from "@/features/inspector/hooks";
import { errorCode } from "@/features/inspector/inspectionsRepo";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { HA_PER_FEDDAN, type LatLng } from "@/lib/geo";
import { shown } from "@/lib/names";
import { adminRepo } from "./adminRepo";
import { parseKml, type KmlParcel } from "./kml";

const MOST_PARCELS = 300; // in one file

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
  if (/\b(fallow|bare|not planted|no crop)\b|بور/.test(hay)) return NOTHING_PLANTED;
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
  const crops = useCrops();
  const [step, setStep] = useState(1);
  const [picking, setPicking] = useState<number | null>(null); // the parcel whose crop is being chosen

  const [kmlText, setKmlText] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parcels, setParcels] = useState<(KmlParcel & { cropId: number | null; cropFromFile: boolean })[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [farmName, setFarmName] = useState("");
  const [governorateId, setGovernorateId] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [tooSmall, setTooSmall] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const ar = i18n.language === "ar";
  const cropChoices = [...(crops.data ?? []), { id: NOTHING_PLANTED, crop: "none" as const, nameEn: "", nameAr: "" }];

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
      if (parsed.parcels.length > MOST_PARCELS) {
        setFileError(t("admin.import.tooMany", { count: parsed.parcels.length, most: MOST_PARCELS }));
        return;
      }
      setKmlText(text);
      setTooSmall([]);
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
  const ready = [!!kmlText && parcels.length > 0 && farmName.trim().length > 0 && governorateId !== null && !checking, true, namesOk && cropsOk && !saving][step - 1];

  /** The backend tries the shapes first: one that can't hold a single square is named and left out. */
  const checkShapes = async () => {
    setChecking(true);
    setFileError(null);
    try {
      const bad = await adminRepo.checkShapes(parcels);
      if (bad.length === parcels.length) return setFileError(t("admin.import.allTooSmall"));
      setTooSmall((earlier) => [...earlier, ...bad.map((i) => parcels[i].name)]);
      setParcels((list) => list.filter((_, i) => !bad.includes(i)));
      setStep(2);
    } catch (e) {
      setFileError(t(errorCode(e) === "bad_shape" ? "admin.import.tooBig" : "admin.import.failed"));
    } finally {
      setChecking(false);
    }
  };

  const save = async () => {
    if (!kmlText || governorateId === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      await adminRepo.importFarm({
        kmlText,
        farmName,
        governorateId,
        parcels: parcels.map((p) => ({ ...p, name: p.name.trim(), cropId: p.cropId === NOTHING_PLANTED ? null : p.cropId })),
      });
      await queryClient.invalidateQueries();
      tell({ icon: "healthy", tone: "success", title: t("admin.import.savedTitle"), body: t("admin.import.savedBody", { count: parcels.length }) });
      if (router.canGoBack()) router.back();
      else router.replace("/farms");
    } catch (e) {
      const word = errorCode(e);
      setSaveError(t(word === "exists" ? "admin.import.exists" : word === "bad_shape" ? "admin.import.tooBig" : "admin.import.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("admin.import.title") }} />
      <FormScroll key={step} contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <Steps now={step} />
        {step === 1 ? (
          <>
            <Pressable
              onPress={() => void pickFile()}
              accessibilityRole="button"
              style={({ pressed }) => ({
                minHeight: 120,
                alignItems: "center",
                justifyContent: "center",
                gap: space.sm,
                padding: space.lg,
                borderRadius: radius.card,
                borderWidth: 2,
                borderStyle: "dashed",
                borderColor: colors.brand,
                backgroundColor: colors.selectedTint,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Icon name="upload" size={34} color={colors.brand} />
              <AppText variant="bodyStrong" color={colors.brand}>
                {fileName ? t("admin.import.otherFile") : t("admin.import.chooseFile")}
              </AppText>
            </Pressable>
            {fileName ? <Banner tone="success" title={t("admin.import.found", { count: parcels.length, file: fileName })} body={skipped > 0 ? t("admin.import.skipped", { count: skipped }) : undefined} /> : null}
            {fileError ? <Banner tone="danger" title={fileError} /> : null}
            <AppText variant="caption">{t("admin.import.fileHint")}</AppText>
            <TextField label={t("admin.import.farmName")} value={farmName} onChangeText={setFarmName} maxLength={80} />
            <PickField
              label={t("admin.import.governorate")}
              placeholder={t("admin.import.chooseGovernorate")}
              value={governorateId}
              onChange={setGovernorateId}
              choices={(governorates.data ?? []).map((g) => ({ value: g.id, label: ar ? g.nameAr : g.nameEn }))}
            />
          </>
        ) : step === 2 ? (
          <>
            <AppText variant="section" accessibilityRole="header">
              {t("admin.import.bordersRight")}
            </AppText>
            <View style={{ height: 380, borderRadius: radius.card, overflow: "hidden" }}>
              <FarmMap parcels={parcels.flatMap((p, i) => ringsOf(p).map((boundary, k) => ({ id: `${i}-${k}`, name: p.name, boundary, status: "noData" as const, outlineOnly: true })))} />
            </View>
            {tooSmall.length > 0 ? (
              <Banner tone="warning" title={t("admin.import.cantAdd", { count: tooSmall.length })} body={tooSmall.map((name) => t("admin.import.tooSmall", { name: shown(name) })).join("\n")} />
            ) : null}
            <AppText variant="secondary">{t("admin.import.bordersHint")}</AppText>
          </>
        ) : (
          <>
            <AppText variant="section" accessibilityRole="header">
              {t("admin.import.namesAndCrops")}
            </AppText>
            {parcels.map((p, i) => (
              <Card key={i}>
                <TextField label={t("admin.import.parcelName", { n: i + 1 })} hint={t("admin.farms.feddan", { value: (p.areaHa / HA_PER_FEDDAN).toFixed(2) })} value={p.name} onChangeText={(v) => rename(i, v)} maxLength={80} />
                <CropField label={t("admin.import.crop")} crops={cropChoices} value={p.cropId} placeholder={t("inspect.chooseCrop")} onPress={() => setPicking(i)} />
                {p.cropFromFile ? <AppText variant="caption">{t("admin.import.cropFromFile")}</AppText> : null}
              </Card>
            ))}
            {!namesOk ? <Banner tone="warning" title={t("admin.import.namesNeeded")} /> : null}
            {!cropsOk ? <Banner tone="info" title={t("admin.import.cropsNeeded")} /> : null}
            <AppText variant="caption">{t("admin.import.picturesHint")}</AppText>
            {saveError ? <Banner tone="danger" title={saveError} /> : null}
          </>
        )}
      </FormScroll>
      <BottomBar>
        {saving ? (
          <View style={{ flex: 1 }}>
            <Banner title={t("admin.import.progressShapes")} />
          </View>
        ) : (
          <>
            {step > 1 ? <Button label={t("common.goBack")} kind="secondary" onPress={() => setStep(step - 1)} /> : null}
            <Button
              label={t(step === 1 ? "admin.import.nextBorders" : step === 2 ? "admin.import.nextCrops" : "admin.import.save")}
              onPress={() => (step === 1 ? void checkShapes() : step === 2 ? setStep(3) : void save())}
              disabled={!ready}
            />
          </>
        )}
      </BottomBar>
      <CropSheet
        visible={picking !== null}
        title={t("admin.import.whichCrop", { name: shown(parcels[picking ?? 0]?.name ?? "") })}
        crops={cropChoices}
        value={picking === null ? null : parcels[picking].cropId}
        onClose={() => setPicking(null)}
        onPick={(c) => {
          if (picking !== null) setCrop(picking, c);
          setPicking(null);
        }}
      />
    </View>
  );
}

/** Which of the three steps this is. */
function Steps({ now }: { now: number }) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="caption">{t("admin.import.stepOf", { n: now, all: 3 })}</AppText>
      <View aria-hidden style={{ flexDirection: "row", gap: 6 }}>
        {[1, 2, 3].map((n) => (
          <View key={n} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: n <= now ? colors.brand : colors.border }} />
        ))}
      </View>
    </View>
  );
}

/** The outer borders of a shape from the file. */
function ringsOf({ geometry: g }: KmlParcel): LatLng[][] {
  return (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map((polygon) => polygon[0].map(([longitude, latitude]) => ({ latitude, longitude })));
}
