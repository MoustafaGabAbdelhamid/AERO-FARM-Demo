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
import { askFirst } from "@/components/Popup";
import { WaitsTag } from "@/components/WaitsTag";
import { StateMessage } from "@/components/StateMessage";
import { Step } from "@/components/Step";

import { fonts, mapStyle, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { openInMaps } from "@/features/fields/advice";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField } from "@/features/fields/hooks";
import type { Field } from "@/features/fields/types";
import { middleOf } from "@/features/moderator/components/farmMapShared";
import { isOffline } from "@/lib/api";
import { metresFrom } from "@/lib/geo";
import { shown } from "@/lib/names";
import { newNumber } from "@/lib/number";
import { DRAFTS, OFFLINE } from "@/lib/offline/mode";
import { photoStore } from "@/lib/offline/photoStore";
import { useWide } from "@/lib/useWide";
import { drafts, photoName, type Visit } from "./drafts";
import { useCrops, useMyRequests } from "./hooks";
import { errorCode, inspectionsRepo, type ReportRequest } from "./inspectionsRepo";
import { byWhatIsFirst, isToDo, squareNumbers } from "./requestStyle";
import { OwnersToCall } from "./OwnersToCall";
import { smallPhoto } from "./smallPhoto";
import { SentReport } from "./SentReport";
import { StatusLabel } from "./StatusLabel";
import { useColors, useLooks } from "@/lib/settings";

type Photo = { number: string; uri: string };
type Spot = Visit;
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
  const { NEEDS_REPORT } = useLooks();
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const requests = useMyRequests();
  const request = requests.data?.find((r) => r.id === requestId);
  const { data: field, isPending: fieldPending, isError: fieldFailed, refetch: loadField } = useField(request?.parcelId ?? "");
  const [sent, setSent] = useState<"sent" | "queued" | null>(null);
  const wide = useWide();

  if (requests.isPending || (request && fieldPending)) return <LoadingScreen map />;
  if (requests.isError)
    return <StateMessage icon="offline" title={t("inspect.loadErrorTitle")} body={t("inspect.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void requests.refetch()} />;
  // "Not found" is only said when the backend really answered that.
  if (request && fieldFailed && !field) return <StateMessage icon="offline" title={t("offline.none")} body={t("inspect.openOnce")} actionLabel={t("common.retry")} onAction={() => void loadField()} />;
  if (!request || !field) return <StateMessage icon="notFound" title={t("inspect.notFoundTitle")} body={t("inspect.notFoundBody")} />;
  if (sent) return <Sent how={sent} next={[...requests.data].sort(byWhatIsFirst).find((r) => isToDo(r) && r.id !== request.id)} />;

  const waits = !!request.waits;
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
            <ReportForm key={request.id} request={request} onDirections={() => void openInMaps(middleOf(place), field.name)} field={field} onSent={setSent} />
          ) : (
            <View style={{ gap: space.md }}>
              {waits ? <WaitsTag /> : <StatusLabel status={request.status} />}
              <AppText variant="body">{t(waits ? "queue.waits" : `inspect.stateHint.${request.status}`)}</AppText>
              <SentReport request={request} />
              {request.status === "cancelled" ? <Button label={t("inspect.toList")} kind="secondary" onPress={() => router.dismissTo("/")} inline /> : null}
            </View>
          )}
        </View>
      </FormScroll>
    </View>
  );
}

/** After sending: what happens now, and the next place to go. */
function Sent({ how, next }: { how: "sent" | "queued"; next?: ReportRequest }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <View style={{ flex: 1, padding: space.xl, gap: space.lg, justifyContent: "center", backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: "" }} />
      <Lead icon="healthy" tone="success" size={76} />
      <AppText variant="title" accessibilityRole="header">
        {t(how === "sent" ? "inspect.savedTitle" : "inspect.queuedTitle")}
      </AppText>
      <AppText variant="body" color={colors.textSecondary}>
        {t(how === "sent" ? "inspect.savedBody" : "inspect.queuedBody")}
      </AppText>
      {how === "queued" ? <Banner tone="success" icon="phone" title={t("inspect.safeHere")} body={t("inspect.safeHereBody")} /> : null}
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

function ReportForm({ request, field, onDirections, onSent }: { request: ReportRequest; field: Field; onDirections: () => void; onSent: (how: "sent" | "queued") => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const crops = useCrops();

  // What was done before, here or before the app was closed.
  const [before] = useState(() => drafts.of(request.id));
  const [spot, setSpot] = useState<SpotState>({ kind: "checking" });
  const [visit, setVisit] = useState<Visit | null>(before?.visit ?? null); // where the photos were taken
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [cropId, setCropId] = useState<number | null>(before?.cropId ?? null);
  const [twoCrops, setTwoCrops] = useState(before?.twoCrops ?? false);
  const [secondCropId, setSecondCropId] = useState<number | null>(before?.secondCropId ?? null);
  const [note, setNote] = useState(before?.note ?? "");
  const [picking, setPicking] = useState<"first" | "second" | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const started = useRef(false);
  const [number] = useState(() => before?.number ?? newNumber()); // of this report: sending it again after a lost answer counts once
  const [ready4draft, setReady4draft] = useState(!before); // the kept photos are back
  const gone = useRef(false); // sent or thrown away: no draft any more

  // The kept photos come back.
  useEffect(() => {
    if (!before) return;
    let here = true;
    void Promise.all(before.photos.map(async (n) => ({ number: n, base64: await photoStore.get(photoName(n)) }))).then((list) => {
      if (!here) return;
      setPhotos(list.flatMap((p) => (p.base64 ? [{ number: p.number, uri: `data:image/jpeg;base64,${p.base64}` }] : [])));
      setReady4draft(true);
    });
    return () => {
      here = false;
    };
  }, [before]);
  // Everything is kept as it is made.
  const begun = photos.length > 0 || cropId !== null || note.trim() !== "";
  useEffect(() => {
    if (!ready4draft || gone.current) return;
    if (begun) drafts.save({ request: request.id, parcel: request.parcelName, number, photos: photos.map((p) => p.number), visit, cropId, twoCrops, secondCropId, note });
    else if (drafts.of(request.id)) void drafts.remove(request.id, true);
  }, [begun, ready4draft, request.id, request.parcelName, number, photos, visit, cropId, twoCrops, secondCropId, note]);

  const place = request.square ?? field.boundary;
  /** The backend checks the place. Without internet the phone does it itself; the backend checks again later. */
  const checkPlace = async (lat: number, lng: number, accuracyM: number) => {
    try {
      return await inspectionsRepo.checkSpot(request.id, lat, lng, accuracyM);
    } catch (e) {
      if (!OFFLINE || !isOffline(e)) throw e;
      const distanceM = metresFrom({ latitude: lat, longitude: lng }, place);
      const allowedM = request.square ? Math.min(15, Math.max(5, accuracyM)) : 30; // the same rule as in the backend
      return { distanceM, allowedM, ok: distanceM <= allowedM };
    }
  };
  const checkLocation = async (): Promise<Spot | null> => {
    setSpot({ kind: "checking" });
    const answer = (s: SpotState) => {
      setSpot(s);
      return s.kind === "ok" ? s.spot : null;
    };
    try {
      if (!(await Location.hasServicesEnabledAsync())) return answer({ kind: "gpsOff" });
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return answer({ kind: "denied" });
      const pos = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Highest,
          mayShowUserSettingsDialog: false, // no second question from Google: outside, the GPS alone is exact enough
        }),
        new Promise<null>((done) => setTimeout(() => done(null), LONGEST_SEARCH_MS)),
      ]);
      if (!pos) return answer({ kind: "failed" });
      const accuracyM = pos.coords.accuracy ?? 50;
      const check = await checkPlace(pos.coords.latitude, pos.coords.longitude, accuracyM);
      if (!check) return answer({ kind: "failed" });
      if (!check.ok) return answer({ kind: "tooFar", distanceM: check.distanceM, allowedM: check.allowedM });
      return answer({ kind: "ok", spot: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM, distanceM: check.distanceM, at: new Date().toISOString(), notReal: pos.mocked === true } });
    } catch (e) {
      // Some phones throw instead of answering "off" when location services are off.
      return answer({ kind: /location.*(off|disabled|unavailable)/i.test(errorCode(e)) ? "gpsOff" : "failed" });
    }
  };

  // Check the location as soon as the screen opens.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void checkLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const havePhotos = photos.length === request.photosNeeded;
  const here = spot.kind === "ok";
  const atParcel = here || (havePhotos && !!visit); // with all photos taken there, the rest can be written anywhere

  const takePhoto = async () => {
    setPhotoError(null);
    let at = spot.kind === "ok" ? spot.spot : null;
    if (!at || Date.now() - Date.parse(at.at) > SPOT_TOO_OLD_MS) at = await checkLocation();
    if (!at) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setPhotoError(t("inspect.cameraDenied"));
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, exif: false });
    if (result.canceled || !result.assets[0]) return;
    try {
      const small = await smallPhoto(result.assets[0]);
      const photo = { number: newNumber(), uri: `data:image/jpeg;base64,${small.base64}` };
      await photoStore.put(photoName(photo.number), small.base64);
      setVisit({ ...at, at: new Date().toISOString() });
      setPhotos((list) => [...list, photo].slice(0, request.photosNeeded));
    } catch {
      setPhotoError(t("inspect.photoFailed"));
    }
  };

  const choices = [...(crops.data ?? []), { id: NOTHING_PLANTED, crop: "none" as const, nameEn: "", nameAr: "" }];
  const cropOk = cropId != null && (!twoCrops || (cropId !== NOTHING_PLANTED && secondCropId != null));
  const ready = atParcel && havePhotos && cropOk && !saving;

  const send = async () => {
    if (!visit || !profile || cropId == null) return;
    setSaving(true);
    setSaveError(null);
    gone.current = true;
    try {
      const how = await inspectionsRepo.submitReport({
        requestId: request.id,
        about: request.parcelName,
        inspectorId: profile.id,
        number,
        lat: visit.lat,
        lng: visit.lng,
        accuracyM: visit.accuracyM,
        madeAt: visit.at,
        notReal: visit.notReal,
        cropId: cropId === NOTHING_PLANTED ? null : cropId,
        secondCropId: twoCrops ? secondCropId : null,
        note,
        photos: photos.map((p) => ({ number: p.number, name: photoName(p.number) })),
      });
      await drafts.remove(request.id, false);
      onSent(how);
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      await queryClient.invalidateQueries({ queryKey: ["inspections"] });
    } catch (e) {
      gone.current = false;
      const code = errorCode(e);
      if (code === "cancelled" || code === "not_found") void queryClient.invalidateQueries({ queryKey: ["requests"] }); // the page then says so
      setSaveError(t(code === "too_far" ? "inspect.tooFarSave" : code === "already_sent" ? "inspect.alreadySent" : "inspect.saveFailed"));
    } finally {
      setSaving(false);
    }
  };
  const throwAway = () =>
    askFirst({
      tone: "danger",
      icon: "close",
      title: t("inspect.discardTitle"),
      body: t("inspect.discardBody", { count: photos.length }),
      yes: t("inspect.discard"),
      no: t("inspect.keepDraft"),
      onYes: () => {
        setPhotos([]);
        setVisit(null);
        setCropId(null);
        setTwoCrops(false);
        setSecondCropId(null);
        setNote("");
      },
    });
  const removePhoto = (i: number) => {
    void photoStore.remove(photoName(photos[i].number));
    if (photos.length === 1) setVisit(null);
    setPhotos((list) => list.filter((_, j) => j !== i));
  };

  const where = request.square ? "square" : "parcel"; // the words name the place that was asked for
  return (
    <>
      <Step n={1} title={t(`inspect.goTo.${where}`)} state={atParcel ? "done" : "now"}>
        {here || !atParcel ? <SpotMessage spot={spot} where={where} /> : <AppText variant="secondary">{t("inspect.wasThere")}</AppText>}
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
                  <IconButton icon="close" label={t("inspect.removePhoto", { n: i + 1 })} size={18} color={mapStyle.tagText} fill={mapStyle.tag} onPress={() => removePhoto(i)} />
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
      {begun ? (
        <View style={{ gap: space.xs }}>
          {DRAFTS ? <AppText variant="caption">{t("inspect.draftKept")}</AppText> : null}
          <Button label={t("inspect.discard")} icon="close" kind="dangerQuiet" small inline onPress={throwAway} disabled={saving} />
        </View>
      ) : null}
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
  const colors = useColors();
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
