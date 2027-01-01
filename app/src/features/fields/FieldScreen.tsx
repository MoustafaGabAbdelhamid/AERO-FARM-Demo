// The farm owner's parcel: a map with its 10 m squares, and a panel that says what is wrong and what
// to do. A tap on a square shows that square in the panel. Farm owners don't see scores or forecasts.
import type BottomSheet from "@gorhom/bottom-sheet";
import { requestForegroundPermissionsAsync } from "expo-location";
import { Stack, useRouter } from "expo-router";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { CloudsTag } from "@/components/CloudsTag";
import { CropLabel } from "@/components/CropIcon";
import { Icon, type IconName } from "@/components/Icon";
import { Banner } from "@/components/Label";
import { MapButton, MapNote, MapPanel, usePanelInset } from "@/components/MapParts";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateLegend } from "@/components/StateLegend";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, STATUS, stateOf, type Status } from "@/constants/labels";
import { radius, space } from "@/constants/theme";
import { useAlerts } from "@/features/alerts/alertsStore";
import { isStale, shortDate } from "@/lib/dates";
import { areaLabelValues } from "@/lib/geo";
import { CAUSE_ICON, openInMaps, problemOf, todoKey, todoSentence } from "./advice";
import { FieldMap } from "./components/FieldMap";
import { LookFirst } from "./components/LookFirst";
import { PictureDate } from "./components/PictureDate";
import { OwnerSensorTips } from "@/features/sensors/SensorCard";
import { useField, useFieldSquares } from "./hooks";
import type { Field, FieldSquare } from "./types";
import { useWide } from "@/lib/useWide";
import { shown } from "@/lib/names";
import { useColors, useLooks } from "@/lib/settings";
import { useTapHint } from "@/lib/tapHint";

export function FieldScreen({ id, focusProblem = false }: { id: string; focusProblem?: boolean }) {
  const { t } = useTranslation();
  const { data: field, isPending, isError, refetch } = useField(id);
  if (isPending) return <LoadingScreen map />;
  if (isError)
    return <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />;
  if (!field) return <StateMessage icon="notFound" title="" body={t("field.notFound")} />;
  return <FieldDetail field={field} focusProblem={focusProblem} />;
}

function FieldDetail({ field, focusProblem }: { field: Field; focusProblem: boolean }) {
  const colors = useColors();
  const wide = useWide();
  const { t } = useTranslation();
  const router = useRouter();
  const panel = useRef<ComponentRef<typeof BottomSheet>>(null);
  const { onLayout, inset, endInset } = usePanelInset();
  const { data: squares = [], isError: squaresFailed, refetch: loadSquares } = useFieldSquares(field.id);
  const [selected, setSelected] = useState<FieldSquare | null>(null);
  const { hint, tapped } = useTapHint("square");
  const [showMe, setShowMe] = useState(false);

  // "Show me where": zoom to the squares that need work.
  const problemArea = useMemo(
    () => (focusProblem ? squares.filter((s) => needsAttention(s.status)).flatMap((s) => s.corners) : undefined),
    [focusProblem, squares],
  );
  const findMe = async () => setShowMe((await requestForegroundPermissionsAsync()).granted);

  return (
    <View onLayout={onLayout} style={{ flex: 1, backgroundColor: colors.page }}>
      {/* On a computer the bar on top has the name and the way back. */}
      <Stack.Screen options={{ headerShown: wide, title: shown(field.name) }} />
      <FieldMap
        field={field}
        squares={squares}
        selected={selected}
        onSelect={(square) => {
          setSelected(square);
          if (!square) return;
          tapped();
          panel.current?.snapToIndex(1);
        }}
        bottomInset={inset}
        endInset={endInset}
        frameOn={problemArea}
        showMe={showMe}
      />
      {wide ? null : <MapButton icon="back" label={t("common.goBack")} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />}
      {/* The browser's drawing has no place to show yet. */}
      {Platform.OS === "web" ? null : <MapButton icon="gps" label={t("owner.myPlace")} side="end" onPress={() => void findMe()} />}
      {hint && squares.length > 0 ? <MapNote icon="tapHint" text={t("field.tapHint")} bottom={inset} end={endInset} /> : null}

      <MapPanel ref={panel}>
        {selected ? <SquarePart square={selected} name={field.name} onClose={() => setSelected(null)} /> : <ParcelPart field={field} onRetrySquares={squaresFailed ? () => void loadSquares() : undefined} />}
      </MapPanel>
    </View>
  );
}

function ParcelPart({ field, onRetrySquares }: { field: Field; onRetrySquares?: () => void }) {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { fresh, markDone, undoDone } = useAlerts();
  const status = field.status.today;
  const cause = problemOf(field);
  const alerts = fresh.filter((a) => a.field.id === field.id);
  const finish = () => {
    alerts.forEach((a) => markDone(a.id));
    showToast({ text: t("alerts.movedToDone"), action: t("alerts.undo"), onAction: () => alerts.forEach((a) => undoDone(a.id)) });
  };
  return (
    <>
      <View style={{ gap: space.sm }}>
        <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
          {field.name}
        </AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
          <StatusChip status={status} />
          <CloudsTag clouds={field.clouds} />
        </View>
        <CropLabel crop={field.crop} label={`${t(`crop.${field.crop}`)} · ${t("common.area", areaLabelValues(field.areaHa))}`} />
      </View>

      {onRetrySquares ? (
        <Banner tone="warning" icon="offline" title={t("owner.squaresFailed")} body={t("owner.squaresFailedBody")}>
          <Button label={t("common.retry")} kind="secondary" small inline onPress={onRetrySquares} />
        </Banner>
      ) : null}
      {/* Old picture: look first, before any advice. */}
      {field.updatedAt && isStale(field.updatedAt) ? <LookFirst updatedAt={field.updatedAt} /> : null}
      {!field.updatedAt ? (
        <Advice status="noData" icon="oldData" title={t("owner.firstPicture")} body={t("owner.firstPictureBody")} />
      ) : (
        <Advice
          status={status}
          icon={cause ? CAUSE_ICON[cause] : STATUS[status].icon}
          title={cause ? t(`problem.${cause}`) : needsAttention(status) ? t(`state.${stateOf(status)}`) : t("owner.nothingTitle")}
          body={todoSentence(t, field)}
        />
      )}
      {alerts.length > 0 ? (
        <ButtonRow>
          <Button label={t("alerts.didIt")} icon="done" onPress={finish} />
        </ButtonRow>
      ) : null}

      <OwnerSensorTips parcelId={field.id} />
      {field.updatedAt ? <StateLegend /> : null}
      {field.updatedAt ? <Button label={t("share.title")} icon="note" kind="secondary" small inline onPress={() => router.push({ pathname: "/share", params: { id: field.id } })} /> : null}
      <View style={{ gap: space.xs }}>
        <PictureDate day={field.updatedAt} />
        {field.clouds ? <AppText variant="caption">{t("owner.cloudsBody", { date: shortDate(field.updatedAt, 0, i18n.language) })}</AppText> : null}
        {field.isTrialModel ? <AppText variant="caption">{t("field.trialModel")}</AppText> : null}
      </View>
    </>
  );
}

/** One square of the parcel: its state, what to do there, and the way to it. */
function SquarePart({ square, name, onClose }: { square: FieldSquare; name: string; onClose: () => void }) {
  const colors = useColors();
  const { t } = useTranslation();
  const { status } = square;
  const cause = square.causes.today;
  return (
    <>
      <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <AppText variant="title" accessibilityRole="header" style={{ flex: 1, fontSize: 24 }}>
            {t("moderator.square")}
          </AppText>
          <IconButton icon="close" label={t("common.close")} fill={colors.sunk} size={20} onPress={onClose} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
          <StatusChip status={status} />
          <AppText variant="secondary">{t("owner.squareSize")}</AppText>
        </View>
      </View>
      <Advice
        status={status}
        icon={cause ? CAUSE_ICON[cause] : STATUS[status].icon}
        title={cause ? t(`problem.${cause}`) : needsAttention(status) ? t(`state.${stateOf(status)}`) : t("owner.nothingTitle")}
        body={t(todoKey(status, cause))}
      />
      <ButtonRow>
        <Button label={t("field.openInMaps")} icon="openMaps" hint={t("field.openInMapsHint")} onPress={() => void openInMaps(square.center, name)} />
      </ButtonRow>
    </>
  );
}

/** What is wrong and what to do, in the colour of the state. */
function Advice({ status, icon, title, body }: { status: Status; icon: IconName; title: string; body: string }) {
  const s = useLooks().STATUS[status];
  return (
    <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: s.tint }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name={icon} size={28} color={s.text} />
        <AppText variant="section" color={s.text} style={{ flex: 1 }}>
          {title}
        </AppText>
      </View>
      <AppText variant="body">{body}</AppText>
    </View>
  );
}
