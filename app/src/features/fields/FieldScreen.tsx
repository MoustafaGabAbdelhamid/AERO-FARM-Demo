// The farm owner's parcel: a map with its 10 m squares, and a panel that says what is wrong and what
// to do. A tap on a square shows that square in the panel. Farm owners don't see scores or forecasts.
import type BottomSheet from "@gorhom/bottom-sheet";
import { requestForegroundPermissionsAsync } from "expo-location";
import { Stack, useRouter } from "expo-router";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Platform, useWindowDimensions, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { CropLabel } from "@/components/CropIcon";
import { Icon, type IconName } from "@/components/Icon";
import { MapButton, MapNote, MapPanel, PANEL_HALF } from "@/components/MapParts";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateLegend } from "@/components/StateLegend";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, STATUS, stateOf, type Status } from "@/constants/labels";
import { colors, radius, space } from "@/constants/theme";
import { useAlerts } from "@/features/alerts/alertsStore";
import { isStale } from "@/lib/dates";
import { areaLabelValues } from "@/lib/geo";
import { CAUSE_ICON, openInMaps, problemOf, todoKey, todoSentence } from "./advice";
import { FieldMap } from "./components/FieldMap";
import { LookFirst } from "./components/LookFirst";
import { PictureDate } from "./components/PictureDate";
import { useField, useFieldSquares } from "./hooks";
import type { Field, FieldSquare } from "./types";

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
  const { t } = useTranslation();
  const router = useRouter();
  const panel = useRef<ComponentRef<typeof BottomSheet>>(null);
  const { height } = useWindowDimensions();
  const { data: squares = [] } = useFieldSquares(field.id);
  const [selected, setSelected] = useState<FieldSquare | null>(null);
  const [tapped, setTapped] = useState(false); // the note is only for the first time
  const [showMe, setShowMe] = useState(false);

  // "Show me where": zoom to the squares that need work.
  const problemArea = useMemo(
    () => (focusProblem ? squares.filter((s) => needsAttention(s.status)).flatMap((s) => s.corners) : undefined),
    [focusProblem, squares],
  );
  const findMe = async () => setShowMe((await requestForegroundPermissionsAsync()).granted);

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ headerShown: false }} />
      <FieldMap
        field={field}
        squares={squares}
        selected={selected}
        onSelect={(square) => {
          setSelected(square);
          if (!square) return;
          setTapped(true);
          panel.current?.snapToIndex(1);
        }}
        bottomInset={height * PANEL_HALF}
        frameOn={problemArea}
        showMe={showMe}
      />
      <MapButton icon="back" label={t("common.goBack")} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      {/* The browser's drawing has no place to show yet. */}
      {Platform.OS === "web" ? null : <MapButton icon="gps" label={t("owner.myPlace")} side="end" onPress={() => void findMe()} />}
      {!tapped && squares.length > 0 ? <MapNote icon="tapHint" text={t("field.tapHint")} bottom={height * PANEL_HALF} /> : null}

      <MapPanel ref={panel}>
        {selected ? <SquarePart square={selected} name={field.name} onClose={() => setSelected(null)} /> : <ParcelPart field={field} />}
      </MapPanel>
    </View>
  );
}

function ParcelPart({ field }: { field: Field }) {
  const { t } = useTranslation();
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
        <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26, lineHeight: 38 }}>
          {field.name}
        </AppText>
        <StatusChip status={status} />
        <CropLabel crop={field.crop} label={`${t(`crop.${field.crop}`)} · ${t("common.area", areaLabelValues(field.areaHa))}`} />
      </View>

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

      {field.updatedAt ? <StateLegend /> : null}
      <View style={{ gap: space.xs }}>
        <PictureDate day={field.updatedAt} />
        {field.isTrialModel ? <AppText variant="caption">{t("field.trialModel")}</AppText> : null}
      </View>
    </>
  );
}

/** One square of the parcel: its state, what to do there, and the way to it. */
function SquarePart({ square, name, onClose }: { square: FieldSquare; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { status } = square;
  const cause = square.causes.today;
  return (
    <>
      <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <AppText variant="title" accessibilityRole="header" style={{ flex: 1, fontSize: 24, lineHeight: 36 }}>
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
  const s = STATUS[status];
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
