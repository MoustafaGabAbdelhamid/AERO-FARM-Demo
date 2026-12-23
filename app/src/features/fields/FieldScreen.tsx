// The farm owner's field screen: satellite map with coloured 10 m squares for NOW, and a draggable panel
// that says what's wrong and what to do. Farm owners don't see forecasts (moderators do, in Part B).
import { Stack } from "expo-router";
import BottomSheet, { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Pressable, useWindowDimensions, View } from "react-native";

import { AppText } from "@/components/AppText";
import { LoadingScreen } from "@/components/Motion";
import { Icon, type IconName } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { StateLegend } from "@/components/StateLegend";
import { needsAttention, STATUS, stateOf, type Status } from "@/constants/labels";
import { colors, fonts, radius, space, touch } from "@/constants/theme";
import { daysSince, isStale, shortDate } from "@/lib/dates";
import { areaLabelValues } from "@/lib/geo";
import { shown } from "@/lib/names";
import { CAUSE_ICON, openInMaps, problemOf, todoKey, todoSentence } from "./advice";
import { LookFirst } from "./components/LookFirst";
import { FieldMap } from "./components/FieldMap";
import { useField, useFieldSquares } from "./hooks";
import type { Cause, Field, FieldSquare } from "./types";

// Panel heights: collapsed (status only), half (default, map still shows the field), nearly full.
const SNAP_POINTS = ["22%", "50%", "90%"];

export function FieldScreen({
  id,
  focusProblem = false,
}: {
  id: string;
  focusProblem?: boolean;
}) {
  const { t } = useTranslation();
  const { data: field, isPending, isError, refetch } = useField(id);

  if (isPending)
    return <LoadingScreen map />;
  if (isError)
    return (
      <StateMessage
        icon="offline"
        title={t("home.errorTitle")}
        body={t("home.errorBody")}
        actionLabel={t("common.retry")}
        onAction={refetch}
      />
    );
  if (!field)
    return <StateMessage icon="notFound" title="" body={t("field.notFound")} />;

  return <FieldDetail field={field} focusProblem={focusProblem} />;
}

function FieldDetail({
  field,
  focusProblem,
}: {
  field: Field;
  focusProblem: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<FieldSquare | null>(null);
  const [tappedOnce, setTappedOnce] = useState(false); // hides the "tap a square" hint
  const { data: squares = [] } = useFieldSquares(field.id);
  const selectedStatus = selected ? selected.status : null;
  const [sheetIndex, setSheetIndex] = useState(1);
  const sheetRef = useRef<BottomSheet>(null);
  const { height } = useWindowDimensions();

  const status = field.status.today;
  const s = STATUS[status];
  const cause = problemOf(field);
  const days = daysSince(field.updatedAt);
  const stale = isStale(field.updatedAt);
  const imageDate = shortDate(field.updatedAt, 0, i18n.language);

  // "Show me where": zoom to the squares that need action (the worst ones first).
  const problemArea = useMemo(() => {
    if (!focusProblem) return undefined;
    const worst = squares.filter((sq) => needsAttention(sq.status));
    return worst.flatMap((sq) => sq.corners);
  }, [focusProblem, squares]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(field.name) }} />

      <FieldMap
        field={field}
        squares={squares}
        selected={selected}
        onSelect={(square) => {
          setSelected(square);
          if (square) setTappedOnce(true);
          // The full-height panel would cover the square's card, so bring it down to half.
          if (square && sheetIndex > 1) sheetRef.current?.snapToIndex(1);
        }}
        bottomInset={height * 0.5}
        frameOn={problemArea}
      />

      {/* First-time hint: nothing else tells a farm owner the map can be tapped. */}
      {!tappedOnce ? <TapHint /> : null}

      {/* Card for the tapped square: what it is, what to do there, and a way to walk to it. */}
      {selected && selectedStatus ? (
        <SquareCard
          status={selectedStatus}
          cause={selected.causes.today}
          onOpenMaps={() => openInMaps(selected.center, field.name)}
          onClose={() => setSelected(null)}
        />
      ) : null}

      <BottomSheet
        ref={sheetRef}
        index={1}
        snapPoints={SNAP_POINTS}
        enableDynamicSizing={false}
        onChange={setSheetIndex}
        handleIndicatorStyle={{
          backgroundColor: colors.textSecondary,
          width: 44,
          height: 5,
        }}
        handleStyle={{ paddingVertical: space.md }}
        backgroundStyle={{ backgroundColor: colors.page, borderRadius: 20 }}
      >
        <BottomSheetScrollView
          contentContainerStyle={{
            paddingHorizontal: space.lg,
            gap: space.lg,
            paddingBottom: space.xxl,
          }}
        >
          {/* What's wrong, first, so it shows even with the panel collapsed. */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.md,
              padding: space.lg,
              borderRadius: radius.card,
              borderWidth: 1.5,
              borderStyle: s.dashed ? "dashed" : "solid",
              borderColor: s.border,
              backgroundColor: s.tint,
            }}
          >
            <Icon
              name={cause ? CAUSE_ICON[cause] : s.icon}
              size={44}
              color={s.text}
            />
            <View style={{ flex: 1 }}>
              {/* Problem first (what), then the state. */}
              <AppText variant="title" color={s.text}>
                {cause ? t(`problem.${cause}`) : t(`state.${stateOf(status)}`)}
              </AppText>
              {cause ? (
                <AppText variant="bodyStrong" color={s.text}>
                  {t(`state.${stateOf(status)}`)}
                </AppText>
              ) : null}
              <AppText variant="secondary" color={s.text}>
                {t("field.imageDate", { date: imageDate })}
              </AppText>
            </View>
          </View>

          {/* Old picture: look first, before any advice. */}
          {stale ? <LookFirst updatedAt={field.updatedAt} /> : null}

          {/* What to do: one sentence, right under the problem. */}
          <Card icon="todo" title={t("field.whatToDo")}>
            <AppText variant="body">{todoSentence(t, field)}</AppText>
          </Card>

          {/* Visible "Show more / Show map" button: many users won't discover dragging. */}
          <Pressable
            onPress={() =>
              sheetRef.current?.snapToIndex(
                sheetIndex >= 2 ? 0 : sheetIndex + 1,
              )
            }
            accessibilityRole="button"
            style={{
              minHeight: touch.min,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: space.xs,
            }}
          >
            <Icon
              name={sheetIndex >= 2 ? "less" : "more"}
              size={22}
              color={colors.brand}
              weight="bold"
            />
            <AppText
              variant="secondary"
              color={colors.brand}
              style={{ fontFamily: fonts.semibold }}
            >
              {sheetIndex >= 2 ? t("field.showMap") : t("field.showMore")}
            </AppText>
          </Pressable>

          {/* Data age and the field's basics. Old data is never presented as current. */}
          <View style={{ gap: space.xs }}>
            {stale ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.xs,
                }}
              >
                <Icon name="oldData" size={18} color={colors.warningText} />
                <AppText
                  variant="secondary"
                  color={colors.warningText}
                  style={{ flex: 1 }}
                >
                  {t("common.outOfDate", { count: days })}
                </AppText>
              </View>
            ) : (
              <AppText variant="secondary">
                {t("common.updatedDaysAgo", { count: days })}
              </AppText>
            )}
            <AppText variant="secondary">
              {t(`crop.${field.crop}`)} ·{" "}
              {t("common.area", areaLabelValues(field.areaHa))}
            </AppText>
          </View>

          <StateLegend />
          {field.isTrialModel ? (
            <AppText variant="caption">{t("field.trialModel")}</AppText>
          ) : null}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
}

function Card({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View
      style={{
        padding: space.lg,
        gap: space.sm,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}
      >
        <Icon name={icon} size={24} color={colors.brand} />
        <AppText variant="bodyStrong">{title}</AppText>
      </View>
      {children}
    </View>
  );
}

// Shown at the top of the map when a square is tapped: its status, and a big button to walk there.
function SquareCard({
  status,
  cause,
  onOpenMaps,
  onClose,
}: {
  status: Status;
  cause?: Cause;
  onOpenMaps: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const s = STATUS[status];
  const todo = t(todoKey(status, cause)); // what to do on THIS part
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        position: "absolute",
        top: space.md,
        left: space.lg,
        right: space.lg,
        gap: space.sm,
        padding: space.md,
        borderRadius: radius.card,
        borderWidth: 1.5,
        borderStyle: s.dashed ? "dashed" : "solid",
        borderColor: s.border,
        backgroundColor: s.tint,
      }}
    >
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: space.md }}
      >
        <Icon name={s.icon} size={30} color={s.text} />
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong" color={s.text}>
            {t(`state.${stateOf(status)}`)}
            {cause ? ` · ${t(`problem.${cause}`)}` : ""}
          </AppText>
          <AppText variant="caption" color={s.text}>
            {t("field.squareHere")}
          </AppText>
        </View>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          hitSlop={12}
          style={{
            width: touch.min,
            height: touch.min,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="close" size={22} color={s.text} weight="bold" />
        </Pressable>
      </View>
      <AppText variant="secondary" color={s.text}>
        {todo}
      </AppText>
      <Pressable
        onPress={onOpenMaps}
        accessibilityRole="button"
        accessibilityHint={t("field.openInMapsHint")}
        style={({ pressed }) => ({
          minHeight: touch.min,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: space.sm,
          borderRadius: radius.card,
          backgroundColor: colors.brand,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Icon name="openMaps" size={22} color={colors.onBrand} />
        <AppText variant="bodyStrong" color={colors.onBrand}>
          {t("field.openInMaps")}
        </AppText>
      </Pressable>
    </View>
  );
}

// Floating hint over the map until the first tap.
function TapHint() {
  const { t } = useTranslation();
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: space.md,
        alignSelf: "center",
        flexDirection: "row",
        alignItems: "center",
        gap: space.sm,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        borderRadius: radius.pill,
        backgroundColor: colors.brand,
      }}
    >
      <Icon name="tapHint" size={22} color={colors.onBrand} />
      <AppText variant="bodyStrong" color={colors.onBrand}>
        {t("field.tapHint")}
      </AppText>
    </View>
  );
}
