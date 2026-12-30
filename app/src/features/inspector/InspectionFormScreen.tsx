// Inspector: the report for one request, in three steps. First the phone checks that the inspector is
// in the asked square (location must be on); only then can the photos be taken; then the crop seen and
// a note. A report that waits or is approved is shown, not edited; a rejected one says why and is redone.
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { CropField, CropSheet, NOTHING_PLANTED } from "@/components/CropSheet";
import { ChoiceChips, SwitchRow, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Lead } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { Step } from "@/components/Step";
import { NEEDS_REPORT } from "@/constants/labels";
import { colors, fonts, mapStyle, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { openInMaps } from "@/features/fields/advice";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField } from "@/features/fields/hooks";
import { middleOf } from "@/features/moderator/components/farmMapShared";
import { shown } from "@/lib/names";
import { newNumber } from "@/lib/number";
import { useWide } from "@/lib/useWide";
import { useCrops, useMyRequests } from "./hooks";
import { errorCode, inspectionsRepo, type ReportRequest } from "./inspectionsRepo";
import { byWhatIsFirst, isToDo, squareNumbers } from "./requestStyle";
import { OwnersToCall } from "./OwnersToCall";
import { smallPhoto } from "./smallPhoto";
import { StatusLabel } from "./StatusLabel";

type Photo = { number: string; uri: string; base64: string };
type Spot = { lat: number; lng: number; accuracyM: number; distanceM: number; at: number };
type SpotState =
  | { kind: "checking" }
  | { kind: "gpsOff" }
  | { kind: "denied" }
  | { kind: "failed" }
  | { kind: "tooFar"; distanceM: number; allowedM: number }
  | { kind: "ok"; spot: Spot };

const MAP_HEIGHT = 280;
const LONGEST_SEARCH_MS = 20_000; // without a GPS signal the phone would search for ever
const SPOT_TOO_OLD_MS = 10 * 60_000; // after 10 minutes, check the location again

export function InspectionFormScreen({ requestId }: { requestId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const requests = useMyRequests();
  const request = requests.data?.find((r) => r.id === requestId);
  const { data: field, isPending: fieldPending } = useField(request?.parcelId ?? "");
  const [sent, setSent] = useState(false);
  const wide = useWide();

  if (requests.isPending || (request && fieldPending)) return <LoadingScreen map />;
  if (requests.isError)
    return <StateMessage icon="offline" title={t("inspect.loadErrorTitle")} body={t("inspect.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void requests.refetch()} />;
  if (!request || !field) return <StateMessage icon="notFound" title={t("inspect.notFoundTitle")} body={t("inspect.notFoundBody")} />;
  if (sent) return <Sent next={[...requests.data].sort(byWhatIsFirst).find((r) => isToDo(r) && r.id !== request.id)} />;

  // The other squares still to visit on this parcel: one tap away.
  const numbers = squareNumbers(requests.data);
  const here = requests.data.filter((r) => r.parcelId === request.parcelId && r.square && (isToDo(r) || r.id === request.id)).sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0));
  const place = request.square ?? field.boundary;
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(field.name) }} />
      <FormScroll contentContainerStyle={{ paddingBottom: 48 }}>
        <View style={{ height: MAP_HEIGHT }}>
          <FieldMap
            field={field}
            squares={[]}
            selected={null}
            onSelect={() => {}}
            bottomInset={0}
            marks={[
              ...here.filter((r) => r.id !== request.id).map((r) => ({ key: r.id, corners: r.square!, color: mapStyle.asked })),
              ...(request.square ? [{ key: request.id, corners: request.square, color: NEEDS_REPORT.solid }] : []),
            ]}
            showMe
          />
        </View>
        <View style={{ padding: space.lg, gap: 20 }}>
          <AppText variant="secondary">
            {[request.farmName, request.square ? t("inspect.squareN", { n: numbers.get(request.id) }) : t("inspect.wholeParcel")].join(" · ")}
          </AppText>
          {here.length > 1 ? (
            <ChoiceChips
              label={t("inspect.squaresHere", { count: here.length })}
              value={request.id}
              onChange={(id) => router.setParams({ id })}
              choices={here.map((r) => ({ value: r.id, label: t("inspect.squareN", { n: numbers.get(r.id) }) }))}
            />
          ) : null}
          {request.status === "rejected" ? (
            <Banner written tone="danger" icon="redo" title={t("inspect.redoTitle")} body={request.lastReviewNote ? t("inspect.redoReason", { reason: request.lastReviewNote }) : undefined} />
          ) : null}
          {isToDo(request) && wide ? (
            <Banner icon="phone" title={t("inspect.onPhone")} body={t("inspect.onPhoneBody")} />
          ) : isToDo(request) ? (
            <ReportForm key={request.id} request={request} onDirections={() => void openInMaps(middleOf(place), field.name)} onSent={() => setSent(true)} />
          ) : (
            <View style={{ gap: space.md }}>
              <StatusLabel status={request.status} />
              <AppText variant="body">{t(`inspect.stateHint.${request.status}`)}</AppText>
              {request.status === "cancelled" ? <Button label={t("inspect.toList")} kind="secondary" onPress={() => router.dismissTo("/")} inline /> : null}
            </View>
          )}
        </View>
      </FormScroll>
    </View>
  );
}

/** After sending: what happens now, and the next place to go. */
function Sent({ next }: { next?: ReportRequest }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <View style={{ flex: 1, padding: space.xl, gap: space.lg, justifyContent: "center", backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: "" }} />
      <Lead icon="healthy" tone="success" size={76} />
      <AppText variant="title" accessibilityRole="header">
        {t("inspect.savedTitle")}
      </AppText>
      <AppText variant="body" color={colors.textSecondary}>
        {t("inspect.savedBody")}
      </AppText>
      <View style={{ gap: space.sm }}>
        {next ? (
          <ButtonRow>
            <Button label={t("inspect.nextPlace", { name: next.parcelName })} onPress={() => router.replace({ pathname: "/inspect/[id]", params: { id: next.id } })} />
          </ButtonRow>
        ) : null}
        <ButtonRow>
          <Button label={t("inspect.toList")} kind={next ? "quiet" : "primary"} onPress={() => router.dismissTo("/")} />
        </ButtonRow>
      </View>
    </View>
  );
}

function ReportForm({ request, onDirections, onSent }: { request: ReportRequest; onDirections: () => void; onSent: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const crops = useCrops();

  const [spot, setSpot] = useState<SpotState>({ kind: "checking" });
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [cropId, setCropId] = useState<number | null>(null);
  const [twoCrops, setTwoCrops] = useState(false);
  const [secondCropId, setSecondCropId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [picking, setPicking] = useState<"first" | "second" | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const started = useRef(false);
  const [number] = useState(newNumber); // of this report: sending it again after a lost answer counts once

  const checkLocation = async () => {
    setSpot({ kind: "checking" });
    try {
      if (!(await Location.hasServicesEnabledAsync())) return setSpot({ kind: "gpsOff" });
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return setSpot({ kind: "denied" });
      const pos = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Highest,
          mayShowUserSettingsDialog: false, // no second question from Google: outside, the GPS alone is exact enough
        }),
        new Promise<null>((done) => setTimeout(() => done(null), LONGEST_SEARCH_MS)),
      ]);
      if (!pos) return setSpot({ kind: "failed" });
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
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, exif: false });
    if (result.canceled || !result.assets[0]) return;
    const a = result.assets[0];
    try {
      const small = await smallPhoto(a);
      setPhotos((list) => [...list, { number: newNumber(), ...small }].slice(0, request.photosNeeded));
    } catch {
      setPhotoError(t("inspect.photoFailed"));
    }
  };

  const choices = [...(crops.data ?? []), { id: NOTHING_PLANTED, crop: "none" as const, nameEn: "", nameAr: "" }];
  const havePhotos = photos.length === request.photosNeeded;
  const cropOk = cropId != null && (!twoCrops || (cropId !== NOTHING_PLANTED && secondCropId != null));
  const ready = atParcel && havePhotos && cropOk && !saving;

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
      for (const p of photos) paths.push(await inspectionsRepo.uploadPhoto(request.id, p.number, p.base64));
      await inspectionsRepo.submitReport({
        requestId: request.id,
        number,
        lat: spot.spot.lat,
        lng: spot.spot.lng,
        accuracyM: spot.spot.accuracyM,
        cropId: cropId === NOTHING_PLANTED ? null : cropId,
        secondCropId: twoCrops ? secondCropId : null,
        note,
        photoPaths: paths,
      });
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      await queryClient.invalidateQueries({ queryKey: ["inspections"] });
      onSent();
    } catch (e) {
      const code = errorCode(e);
      if (code === "cancelled" || code === "not_found") void queryClient.invalidateQueries({ queryKey: ["requests"] }); // the page then says so
      setSaveError(
        t(code === "too_far" ? "inspect.tooFarSave" : code === "already_sent" ? "inspect.alreadySent" : "inspect.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const where = request.square ? "square" : "parcel"; // the words name the place that was asked for
  return (
    <>
      <Step n={1} title={t(`inspect.goTo.${where}`)} state={atParcel ? "done" : "now"}>
        <SpotMessage spot={spot} where={where} />
        {atParcel || spot.kind === "checking" ? null : (
          <ButtonRow>
            <Button label={t(spot.kind === "tooFar" ? "inspect.here" : "inspect.checkAgain")} icon="gps" small onPress={() => void checkLocation()} />
            <Button label={t("inspect.directions")} icon="openMaps" kind="secondary" small onPress={onDirections} />
          </ButtonRow>
        )}
      </Step>

      <OwnersToCall requestId={request.id} />

      <Step n={2} title={t("inspect.step.photos", { count: request.photosNeeded })} state={!atParcel ? "locked" : havePhotos ? "done" : "now"} why={t("inspect.photosLocked")}>
        {photos.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {photos.map((p, i) => (
              <View key={p.uri + i}>
                <Image source={{ uri: p.uri }} style={{ width: 92, height: 112, borderRadius: 10 }} contentFit="cover" accessibilityLabel={t("inspect.photoN", { n: i + 1 })} />
                <View style={{ position: "absolute", top: 0, end: 0 }}>
                  <IconButton icon="close" label={t("inspect.removePhoto", { n: i + 1 })} size={18} color={mapStyle.tagText} fill={mapStyle.tag} onPress={() => setPhotos((list) => list.filter((_, j) => j !== i))} />
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {havePhotos ? null : (
          <ButtonRow>
            <Button label={t("inspect.takePhotoN", { n: photos.length + 1, total: request.photosNeeded })} icon="camera" onPress={() => void takePhoto()} />
          </ButtonRow>
        )}
        {photoError ? <Banner tone="danger" title={photoError} /> : null}
      </Step>

      <Step n={3} title={t("inspect.sayWhat")} state={!atParcel || !havePhotos ? "locked" : cropOk ? "done" : "now"} why={atParcel ? t("inspect.sayLocked") : undefined}>
        <CropField label={t("inspect.cropSeen")} crops={choices} value={cropId} placeholder={t("inspect.chooseCrop")} onPress={() => setPicking("first")} />
        {cropId != null && cropId !== NOTHING_PLANTED ? <SwitchRow label={t("inspect.twoCrops")} value={twoCrops} onChange={setTwoCrops} /> : null}
        {twoCrops ? <CropField label={t("inspect.secondCrop")} crops={choices} value={secondCropId} placeholder={t("inspect.chooseCrop")} onPress={() => setPicking("second")} /> : null}
        <TextField label={t("inspect.note")} placeholder={t("inspect.notePlaceholder")} value={note} onChangeText={setNote} maxLength={500} multiline />
      </Step>

      {saveError ? <Banner tone="danger" title={saveError} /> : null}
      {havePhotos && atParcel ? (
        <ButtonRow>
          <Button label={saving ? t("inspect.saving") : t("inspect.save")} icon="send" onPress={() => void send()} disabled={!ready} />
        </ButtonRow>
      ) : null}

      <CropSheet
        visible={picking !== null}
        title={t(picking === "second" ? "inspect.whichSecond" : "inspect.whichCrop")}
        crops={picking === "second" ? choices.filter((c) => c.id !== NOTHING_PLANTED && c.id !== cropId) : choices}
        value={picking === "second" ? secondCropId : cropId}
        onClose={() => setPicking(null)}
        onPick={(id) => {
          if (picking === "second") setSecondCropId(id);
          else {
            setCropId(id);
            if (id === NOTHING_PLANTED) setTwoCrops(false);
            if (id === secondCropId) setSecondCropId(null);
          }
          setPicking(null);
        }}
      />
    </>
  );
}

function SpotMessage({ spot, where }: { spot: SpotState; where: "square" | "parcel" }) {
  const { t } = useTranslation();
  if (spot.kind === "checking")
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <ActivityIndicator color={colors.brand} />
        <AppText variant="secondary">{t("inspect.locating")}</AppText>
      </View>
    );
  if (spot.kind === "ok")
    return (
      <AppText variant="secondary" color={colors.successText} style={{ fontFamily: fonts.semibold }}>
        {spot.spot.distanceM < 0.5 ? t(`inspect.inside.${where}`) : t("inspect.nearEdge", { m: Math.round(spot.spot.distanceM) })}
      </AppText>
    );
  if (spot.kind === "tooFar")
    return <AppText variant="body">{t(`inspect.tooFar.${where}`, { m: Math.round(spot.distanceM), allowed: Math.round(spot.allowedM) })}</AppText>;
  return <Banner tone="warning" icon="gps" title={t(spot.kind === "gpsOff" ? "inspect.gpsOff" : spot.kind === "denied" ? "inspect.locationDenied" : "inspect.locationFailed")} />;
}
