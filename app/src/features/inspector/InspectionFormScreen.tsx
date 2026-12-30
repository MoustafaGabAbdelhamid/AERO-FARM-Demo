// Inspector: the report for one request. A map shows the exact square to
// report on and where he is. First the phone checks he is in that square (location must be on), and only then can he take the photos the admin asked for.
// Then: which crop he sees, whether two crops are planted (and the second one), and a note.
// A report waiting for review or approved is shown, not edited; a rejected one says why and is redone.
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { LoadingScreen } from "@/components/Motion";
import { Button } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import { Card, ChoiceChips, Notice, SwitchRow, TextField } from "@/components/Form";
import { CropLabel } from "@/components/CropIcon";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { NEEDS_REPORT } from "@/constants/labels";
import { colors, fonts, mapStyle, radius, space, touch } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { openInMaps } from "@/features/fields/advice";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField } from "@/features/fields/hooks";
import { middleOf } from "@/features/moderator/components/farmMapShared";
import { tell } from "@/components/Popup";
import { localName } from "@/lib/i18n";
import { shown } from "@/lib/names";
import { useCrops, useMyRequests } from "./hooks";
import { errorCode, inspectionsRepo, MAX_PHOTO_BYTES, type ReportRequest } from "./inspectionsRepo";
import { REQUEST_STYLE, squareNumbers } from "./requestStyle";

type Photo = { uri: string; base64: string; mime: string };
type Spot = { lat: number; lng: number; accuracyM: number; distanceM: number; at: number };
type SpotState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "gpsOff" }
  | { kind: "denied" }
  | { kind: "failed" }
  | { kind: "tooFar"; distanceM: number; allowedM: number }
  | { kind: "ok"; spot: Spot };

const MAP_HEIGHT = 280;
const NOTHING = 0; // "nothing planted" in the crop choices
const SPOT_TOO_OLD_MS = 10 * 60_000; // after 10 minutes, check the location again

export function InspectionFormScreen({ requestId }: { requestId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const requests = useMyRequests();
  const request = requests.data?.find((r) => r.id === requestId);
  const { data: field, isPending: fieldPending } = useField(request?.parcelId ?? "");

  if (requests.isPending || (request && fieldPending)) return <LoadingScreen map />;
  if (!request || !field) return <StateMessage icon="notFound" title={t("inspect.notFoundTitle")} body={t("inspect.notFoundBody")} />;

  const s = REQUEST_STYLE[request.status];
  // The other squares asked on this parcel: one tap away.
  const numbers = squareNumbers(requests.data ?? []);
  const here = (requests.data ?? [])
    .filter((r) => r.parcelId === request.parcelId && r.square)
    .sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0));
  const canSend = request.status === "waiting" || request.status === "rejected";
  return (
    <>
      <Stack.Screen options={{ title: shown(field.name) }} />
      <FormScroll contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 48 }}>
        <View style={{ gap: 2 }}>
          <AppText variant="title">{field.name}</AppText>
          <AppText variant="secondary">{request.farmName}</AppText>
          <CropLabel crop={field.crop} label={t(`crop.${field.crop}`)} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.card, borderWidth: 2, borderColor: s.border, backgroundColor: s.tint }}>
          <Icon name={s.icon} size={24} color={s.text} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong" color={s.text}>
              {t(`inspect.state.${request.status}`)}
            </AppText>
            <AppText variant="secondary" color={s.text}>
              {request.status === "rejected"
                ? request.lastReviewNote
                  ? t("inspect.rejectedBecause", { reason: request.lastReviewNote })
                  : t("inspect.rejectedNoReason")
                : t(`inspect.stateHint.${request.status}`, { count: request.photosNeeded })}
            </AppText>
          </View>
        </View>
        {here.length > 1 ? (
          <ChoiceChips
            label={t("inspect.squaresHere", { count: here.length })}
            value={request.id}
            onChange={(id) => router.setParams({ id })}
            choices={here.map((r) => ({
              value: r.id,
              label: `${t("inspect.squareN", { n: numbers.get(r.id) })}${r.status === "pending" || r.status === "approved" ? " ✓" : ""}`,
            }))}
          />
        ) : null}
        {/* The square to report on, and where he is. */}
        {request.square ? (
          <View style={{ gap: space.xs }}>
            <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
              <FieldMap
                field={field}
                squares={[]}
                selected={null}
                onSelect={() => {}}
                bottomInset={0}
                marks={[
                  ...here
                    .filter((r) => r.id !== request.id)
                    .map((r) => ({ key: r.id, corners: r.square!, color: mapStyle.asked })),
                  { key: request.id, corners: request.square, color: NEEDS_REPORT.solid },
                ]}
                showMe
              />
            </View>
            <AppText variant="caption">{t("inspect.squareHint")}</AppText>
          </View>
        ) : null}
        {/* The way there, in the phone's maps app (as on the farm owner's parcel screen). */}
        <View style={{ flexDirection: "row" }}>
          <Button label={t("field.openInMaps")} icon="openMaps" kind="secondary" hint={t("field.openInMapsHint")} onPress={() => void openInMaps(middleOf(request.square ?? field.boundary), field.name)} />
        </View>
        {canSend ? <ReportForm key={request.id} request={request} /> : null}
      </FormScroll>
    </>
  );
}

function ReportForm({ request }: { request: ReportRequest }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const crops = useCrops();

  const [spot, setSpot] = useState<SpotState>({ kind: "idle" });
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [cropId, setCropId] = useState<number | null>(null);
  const [twoCrops, setTwoCrops] = useState(false);
  const [secondCropId, setSecondCropId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const started = useRef(false);

  const checkLocation = async () => {
    setSpot({ kind: "checking" });
    try {
      if (!(await Location.hasServicesEnabledAsync())) return setSpot({ kind: "gpsOff" });
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return setSpot({ kind: "denied" });
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      const accuracyM = pos.coords.accuracy ?? 50;
      const check = await inspectionsRepo.checkSpot(request.id, pos.coords.latitude, pos.coords.longitude, accuracyM);
      if (!check) return setSpot({ kind: "failed" });
      if (!check.ok) return setSpot({ kind: "tooFar", distanceM: check.distanceM, allowedM: check.allowedM });
      setSpot({ kind: "ok", spot: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM, distanceM: check.distanceM, at: Date.now() } });
    } catch (e) {
      // Some phones throw instead of answering "off" when location services are off.
      setSpot({ kind: /location.*(off|disabled|unavailable)/i.test(errorCode(e)) ? "gpsOff" : "failed" });
    }
  };

  // Check the location as soon as the screen opens.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void checkLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const atParcel = spot.kind === "ok";

  const takePhoto = async () => {
    setPhotoError(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setPhotoError(t("inspect.cameraDenied"));
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.5, base64: true, exif: false });
    if (result.canceled || !result.assets[0]) return;
    const a = result.assets[0];
    if (!a.base64) return setPhotoError(t("inspect.photoFailed"));
    if (a.base64.length * 0.75 > MAX_PHOTO_BYTES) return setPhotoError(t("inspect.photoTooBig"));
    setPhotos((list) => [...list, { uri: a.uri, base64: a.base64!, mime: a.mimeType ?? "image/jpeg" }].slice(0, request.photosNeeded));
  };

  const cropChoices = [
    ...(crops.data ?? []).map((c) => ({ value: c.id, label: c.crop === "none" ? localName(c.nameEn, c.nameAr) : t(`crop.${c.crop}`) })),
    { value: NOTHING, label: t("inspect.nothingPlanted") },
  ];
  const secondChoices = cropChoices.filter((c) => c.value !== NOTHING && c.value !== cropId);
  const cropOk = cropId != null && (!twoCrops || (cropId !== NOTHING && secondCropId != null));
  const ready = atParcel && photos.length === request.photosNeeded && cropOk && !saving;

  const send = async () => {
    if (spot.kind !== "ok" || !profile || cropId == null) return;
    if (Date.now() - spot.spot.at > SPOT_TOO_OLD_MS) {
      setSaveError(t("inspect.locationOld"));
      void checkLocation();
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const paths: string[] = [];
      for (const p of photos) paths.push(await inspectionsRepo.uploadPhoto(profile.id, p.base64, p.mime));
      await inspectionsRepo.submitReport({
        requestId: request.id,
        lat: spot.spot.lat,
        lng: spot.spot.lng,
        accuracyM: spot.spot.accuracyM,
        cropId: cropId === NOTHING ? null : cropId,
        secondCropId: twoCrops ? secondCropId : null,
        note,
        photoPaths: paths,
      });
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      await queryClient.invalidateQueries({ queryKey: ["inspections"] });
      tell({ icon: "healthy", tone: "success", title: t("inspect.savedTitle"), body: t("inspect.savedBody") });
      if (router.canGoBack()) router.back();
      else router.replace("/");
    } catch (e) {
      const code = errorCode(e);
      setSaveError(
        code === "photo_too_big"
          ? t("inspect.photoTooBig")
          : code === "too_far"
            ? t("inspect.tooFarSave")
            : code === "already_sent"
              ? t("inspect.alreadySent")
              : t("inspect.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* 1. Location */}
      <Card>
        <StepTitle n={1} title={t("inspect.step.location")} done={atParcel} />
        <SpotMessage spot={spot} square={!!request.square} />
        {spot.kind !== "ok" && spot.kind !== "checking" ? (
          <View style={{ flexDirection: "row" }}>
            <Button label={t("inspect.checkAgain")} icon="gps" kind="secondary" onPress={() => void checkLocation()} />
          </View>
        ) : null}
      </Card>

      {/* 2. Photos: only once he is at the parcel */}
      <Card>
        <StepTitle n={2} title={t("inspect.step.photos", { count: request.photosNeeded })} done={photos.length === request.photosNeeded} />
        {!atParcel ? (
          <AppText variant="secondary">{t("inspect.photosLocked")}</AppText>
        ) : (
          <>
            <AppText variant="secondary">{t("inspect.photoHint")}</AppText>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {photos.map((p, i) => (
                <View key={p.uri + i}>
                  <Image source={{ uri: p.uri }} style={{ width: 96, height: 96, borderRadius: radius.card }} contentFit="cover" accessibilityLabel={t("inspect.photoN", { n: i + 1 })} />
                  <Pressable
                    onPress={() => setPhotos((list) => list.filter((_, j) => j !== i))}
                    accessibilityRole="button"
                    accessibilityLabel={t("inspect.removePhoto", { n: i + 1 })}
                    style={{ position: "absolute", top: -10, end: -10, width: touch.min - 8, height: touch.min - 8, alignItems: "center", justifyContent: "center" }}
                  >
                    <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                      <Icon name="close" size={16} color={colors.text} />
                    </View>
                  </Pressable>
                </View>
              ))}
            </View>
            {photos.length < request.photosNeeded ? (
              <View style={{ flexDirection: "row" }}>
                <Button
                  label={t("inspect.takePhotoN", { n: photos.length + 1, total: request.photosNeeded })}
                  icon="camera"
                  onPress={() => void takePhoto()}
                />
              </View>
            ) : null}
            {photoError ? <Notice tone="warning" text={photoError} /> : null}
          </>
        )}
      </Card>

      {/* 3. What he sees */}
      <Card>
        <StepTitle n={3} title={t("inspect.step.report")} done={cropOk} />
        <ChoiceChips
          label={t("inspect.cropSeen")}
          value={cropId}
          onChange={(v) => {
            setCropId(v);
            if (v === NOTHING) setTwoCrops(false);
            if (v === secondCropId) setSecondCropId(null);
          }}
          choices={cropChoices}
        />
        {cropId !== NOTHING ? <SwitchRow label={t("inspect.twoCrops")} value={twoCrops} onChange={setTwoCrops} /> : null}
        {twoCrops ? <ChoiceChips label={t("inspect.secondCrop")} value={secondCropId} onChange={setSecondCropId} choices={secondChoices} /> : null}
        <TextField label={t("inspect.note")} placeholder={t("inspect.notePlaceholder")} value={note} onChangeText={setNote} maxLength={500} multiline />
      </Card>

      {saveError ? <Notice tone="warning" text={saveError} /> : null}
      {!ready && !saving ? <AppText variant="caption">{t("inspect.finishSteps")}</AppText> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <Button label={saving ? t("inspect.saving") : t("inspect.save")} icon="upload" onPress={() => void send()} disabled={!ready} />
        {saving ? <ActivityIndicator color={colors.brand} /> : null}
      </View>
    </>
  );
}

function StepTitle({ n, title, done }: { n: number; title: string; done: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: done ? colors.brand : colors.placeholder,
        }}
      >
        {done ? <Icon name="done" size={18} color={colors.onBrand} /> : <AppText style={{ fontFamily: fonts.semibold }}>{n}</AppText>}
      </View>
      <AppText variant="section" style={{ flex: 1 }}>
        {title}
      </AppText>
    </View>
  );
}

function SpotMessage({ spot, square }: { spot: SpotState; square: boolean }) {
  const { t } = useTranslation();
  const where = square ? "square" : "parcel"; // the words name the place he was asked to go to
  switch (spot.kind) {
    case "idle":
    case "checking":
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <ActivityIndicator color={colors.brand} />
          <AppText variant="secondary">{t("inspect.locating")}</AppText>
        </View>
      );
    case "gpsOff":
      return <Notice tone="warning" text={t("inspect.gpsOff")} />;
    case "denied":
      return <Notice tone="warning" text={t("inspect.locationDenied")} />;
    case "failed":
      return <Notice tone="warning" text={t("inspect.locationFailed")} />;
    case "tooFar":
      return <Notice tone="warning" text={t(`inspect.tooFar.${where}`, { m: Math.round(spot.distanceM), allowed: Math.round(spot.allowedM) })} />;
    case "ok":
      return (
        <Notice
          tone="success"
          text={spot.spot.distanceM < 0.5 ? t(`inspect.inside.${where}`) : t("inspect.nearEdge", { m: Math.round(spot.spot.distanceM) })}
        />
      );
  }
}
