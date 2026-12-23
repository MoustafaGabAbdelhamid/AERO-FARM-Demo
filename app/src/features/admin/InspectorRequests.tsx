// Admin, on an inspector's page: ask him for reports. The admin picks a farm, taps a parcel on the
// farm's map (only parcels the inspector has access to), then taps one or more 10 m squares in it.
// Each square is one report, with its own number of photos. Below: the state of each report asked;
// cancel one he hasn't answered yet, or delete an answered one with its reports.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, ChoiceChips, Notice } from "@/components/Form";
import { Icon, type IconName } from "@/components/Icon";
import { StateLegend } from "@/components/StateLegend";
import { NEEDS_REPORT, STATUS, stateOf } from "@/constants/labels";
import { colors, fonts, radius, space, touch } from "@/constants/theme";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField, useFields, useFieldSquares } from "@/features/fields/hooks";
import type { FieldSquare } from "@/features/fields/types";
import { inspectionsRepo, type ReportRequest } from "@/features/inspector/inspectionsRepo";
import { REQUEST_STYLE, squareNumbers } from "@/features/inspector/requestStyle";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { confirmAction } from "@/lib/confirm";
import type { Assignment } from "./adminRepo";

type Named = { id: string; name: string };
type ParcelRef = { id: string; farmId: string; name: string };

const MAP_HEIGHT = 360;
const ASKED = "#8A8F94"; // squares he already has an open request for
const PHOTO_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];
const MAX_PHOTOS = 10;

type Pick = { parcelId: string; square: FieldSquare; photos: number };

export function InspectorRequests({
  inspectorId,
  farms,
  parcels,
  assignments,
}: {
  inspectorId: string;
  farms: Named[];
  parcels: ParcelRef[];
  assignments: Assignment[];
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const requests = useQuery({
    queryKey: ["requests", "of", inspectorId],
    queryFn: () => inspectionsRepo.requests({ inspectorId }),
  });
  const [farmId, setFarmId] = useState<string | null>(null);
  const [parcelId, setParcelId] = useState<string | null>(null); // the parcel whose map is open
  const [picks, setPicks] = useState<Pick[]>([]); // the chosen squares, each one report
  const [photos, setPhotos] = useState<number>(3);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "warning" | "success"; text: string } | null>(null);

  // The parcels he may see: whole farms given to him, and single parcels.
  const reachable = useMemo(() => {
    const wholeFarms = new Set(assignments.filter((a) => !a.parcelId).map((a) => a.farmId));
    const single = new Set(assignments.filter((a) => a.parcelId).map((a) => a.parcelId));
    return parcels.filter((p) => wholeFarms.has(p.farmId) || single.has(p.id));
  }, [assignments, parcels]);
  const numbers = squareNumbers(requests.data ?? []);
  const farmChoices = farms.filter((f) => reachable.some((p) => p.farmId === f.id));
  const canAsk = new Set(reachable.map((p) => p.id));
  const nameOf = (id: string) => parcels.find((p) => p.id === id)?.name ?? "";

  const toggle = (parcel: string, square: FieldSquare) =>
    setPicks((list) =>
      list.some((p) => p.parcelId === parcel && p.square.key === square.key)
        ? list.filter((p) => !(p.parcelId === parcel && p.square.key === square.key))
        : [...list, { parcelId: parcel, square, photos }],
    );
  const setPhotosOf = (pick: Pick, n: number) => setPicks((list) => list.map((p) => (p === pick ? { ...p, photos: n } : p)));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["requests"] });

  const ask = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const made = await inspectionsRepo.requestReports(
        inspectorId,
        picks.map((p) => ({ parcelId: p.parcelId, x: p.square.x, y: p.square.y, photos: p.photos })),
      );
      setPicks([]);
      setParcelId(null);
      setMessage({ tone: "success", text: t("admin.requests.made", { count: made }) });
      await refresh();
    } catch {
      setMessage({ tone: "warning", text: t("admin.person.failed") });
    } finally {
      setBusy(false);
    }
  };

  // Not answered yet: cancel. Answered: delete it with its reports and photos (after a clear warning).
  const cancel = (r: ReportRequest) => {
    const waiting = r.status === "waiting";
    const title = waiting ? t("admin.requests.cancel") : t("admin.requests.delete");
    confirmAction(
      title,
      waiting ? t("admin.requests.cancelConfirm", { parcel: r.parcelName }) : t("admin.requests.deleteConfirm", { parcel: r.parcelName }),
      title,
      t("account.cancel"),
      () =>
        void (async () => {
          setMessage(null);
          try {
            if (waiting) await inspectionsRepo.cancelRequest(r.id);
            else await inspectionsRepo.deleteRequest(r.id);
            await refresh();
            await queryClient.invalidateQueries({ queryKey: ["inspections"] });
          } catch {
            setMessage({ tone: "warning", text: t("admin.person.failed") });
          }
        })(),
    );
  };

  return (
    <Card>
      <AppText variant="section">{t("admin.requests.title")}</AppText>
      {message ? <Notice tone={message.tone} text={message.text} /> : null}

      {(requests.data ?? []).length === 0 ? (
        <AppText variant="secondary">{t("admin.requests.none")}</AppText>
      ) : (
        requests.data!.map((r) => {
          const s = REQUEST_STYLE[r.status];
          return (
            <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: s.solid }} />
              <View style={{ flex: 1 }}>
                <AppText variant="body">
                  {r.parcelName}
                  {numbers.has(r.id) ? ` · ${t("inspect.squareN", { n: numbers.get(r.id) })}` : ""} · {r.farmName}
                </AppText>
                <AppText variant="caption" style={{ fontFamily: fonts.semibold, color: s.text }}>
                  {t(`inspect.state.${r.status}`)} · {t("admin.requests.photos", { count: r.photosNeeded })}
                  {r.square ? "" : ` · ${t("admin.requests.wholeParcel")}`}
                </AppText>
              </View>
              <Pressable
                onPress={() => cancel(r)}
                accessibilityRole="button"
                accessibilityLabel={`${r.status === "waiting" ? t("admin.requests.cancel") : t("admin.requests.delete")}: ${r.parcelName}`}
                style={{ minWidth: touch.min, minHeight: touch.min, alignItems: "center", justifyContent: "center", borderRadius: radius.card }}
              >
                <Icon name="remove" size={22} color={colors.warningText} />
              </Pressable>
            </View>
          );
        })
      )}

      <View style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
        <AppText variant="bodyStrong">{t("admin.requests.new")}</AppText>
        {farmChoices.length === 0 ? (
          <AppText variant="secondary">{t("admin.requests.noAccess")}</AppText>
        ) : (
          <>
            <ChoiceChips
              label={t("admin.person.farm")}
              value={farmId}
              onChange={(v) => {
                setFarmId(v);
                setParcelId(null);
              }}
              choices={farmChoices.map((f) => ({ value: f.id, label: f.name }))}
            />
            {farmId && !parcelId ? (
              <FarmPicker
                farmId={farmId}
                canAsk={canAsk}
                counts={(id) => picks.filter((p) => p.parcelId === id).length}
                onPick={setParcelId}
              />
            ) : null}
            {parcelId ? (
              <>
                <AppText variant="section">{nameOf(parcelId)}</AppText>
                <View style={{ flexDirection: "row" }}>
                  <Button label={t("admin.requests.backToFarm")} icon="back" kind="secondary" onPress={() => setParcelId(null)} />
                </View>
                <SquarePicker
                  key={parcelId}
                  parcelId={parcelId}
                  picked={picks.filter((p) => p.parcelId === parcelId).map((p) => p.square)}
                  asked={(requests.data ?? []).filter((r) => r.parcelId === parcelId && r.status !== "approved")}
                  onToggle={(sq) => toggle(parcelId, sq)}
                />
              </>
            ) : null}
            <ChoiceChips
              label={t("admin.requests.photosNeeded")}
              value={photos}
              onChange={(n) => {
                setPhotos(n);
                setPicks((list) => list.map((p) => ({ ...p, photos: n })));
              }}
              choices={PHOTO_CHOICES.map((n) => ({ value: n, label: String(n) }))}
            />
            {picks.length > 0 ? (
              <View style={{ gap: space.xs }}>
                <AppText variant="bodyStrong">{t("admin.requests.reports", { count: picks.length })}</AppText>
                <AppText variant="caption">{t("admin.requests.photosHint")}</AppText>
                {picks.map((p) => (
                  <View key={`${p.parcelId}-${p.square.key}`} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: STATUS[p.square.status].solid }} />
                    <View style={{ flex: 1 }}>
                      <AppText variant="body">{nameOf(p.parcelId)}</AppText>
                      <AppText variant="caption">{`${t(`state.${stateOf(p.square.status)}`)} · ${t("admin.requests.photos", { count: p.photos })}`}</AppText>
                    </View>
                    <RowButton icon="minus" label={t("admin.requests.fewer")} disabled={p.photos <= 1} onPress={() => setPhotosOf(p, p.photos - 1)} />
                    <AppText variant="bodyStrong" style={{ minWidth: 20, textAlign: "center" }}>
                      {String(p.photos)}
                    </AppText>
                    <RowButton icon="add" label={t("admin.requests.more")} disabled={p.photos >= MAX_PHOTOS} onPress={() => setPhotosOf(p, p.photos + 1)} />
                    <RowButton icon="close" label={`${t("admin.person.remove")}: ${nameOf(p.parcelId)}`} onPress={() => toggle(p.parcelId, p.square)} />
                  </View>
                ))}
              </View>
            ) : null}
            <View style={{ flexDirection: "row" }}>
              <Button
                label={t("admin.requests.ask", { count: picks.length })}
                icon="camera"
                onPress={() => void ask()}
                disabled={picks.length === 0 || busy}
              />
            </View>
          </>
        )}
      </View>
    </Card>
  );
}

function RowButton({ icon, label, disabled = false, onPress }: { icon: IconName; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => ({
        width: touch.min - 8,
        height: touch.min - 8,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radius.card,
        backgroundColor: pressed ? colors.pressed : "transparent",
        opacity: disabled ? 0.35 : 1,
      })}
    >
      <Icon name={icon} size={20} color={icon === "close" ? colors.textSecondary : colors.brand} weight="bold" />
    </Pressable>
  );
}

/** The whole farm: tap a parcel to choose squares in it. A number shows how many are chosen there. */
function FarmPicker({ farmId, canAsk, counts, onPick }: { farmId: string; canAsk: Set<string>; counts: (parcelId: string) => number; onPick: (parcelId: string) => void }) {
  const { t } = useTranslation();
  const fields = useFields();
  if (fields.isError) return <Notice tone="warning" text={t("admin.loadErrorBody")} />;
  if (!fields.data) return <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, backgroundColor: colors.placeholder }} />;
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="secondary">{t("admin.requests.tapParcel")}</AppText>
      <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
        <FarmMap
          key={farmId}
          parcels={fields.data
            .filter((f) => f.farmId === farmId)
            .map((f) => ({
              id: f.id,
              name: f.name,
              crop: f.crop,
              cropLabel: f.name, // the tags name the parcels here, not the crops
              boundary: f.boundary,
              status: f.status.today,
              outlineOnly: !canAsk.has(f.id),
              tappable: canAsk.has(f.id),
              badge: counts(f.id) || undefined,
            }))}
          onPressParcel={onPick}
        />
      </View>
      <StateLegend />
    </View>
  );
}

/** One parcel's 10 m squares in their colours: tap each one to report on. */
function SquarePicker({
  parcelId,
  picked,
  asked,
  onToggle,
}: {
  parcelId: string;
  picked: FieldSquare[];
  asked: ReportRequest[];
  onToggle: (sq: FieldSquare) => void;
}) {
  const { t } = useTranslation();
  const field = useField(parcelId);
  const squares = useFieldSquares(parcelId);
  if (field.isError || squares.isError) return <Notice tone="warning" text={t("admin.loadErrorBody")} />;
  if (!field.data || !squares.data) return <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, backgroundColor: colors.placeholder }} />;
  if (squares.data.length === 0) return <Notice text={t("admin.requests.noSquares")} />;
  const taken = new Set(asked.map((r) => r.squareKey));
  const marks = [
    ...asked.flatMap((r) => (r.square ? [{ key: r.id, corners: r.square, color: ASKED }] : [])),
    ...picked.map((sq) => ({ key: sq.key, corners: sq.corners, color: NEEDS_REPORT.solid })),
  ];
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="secondary">{t("admin.requests.tapSquares")}</AppText>
      <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
        <FieldMap
          field={field.data}
          squares={squares.data}
          selected={null}
          onSelect={(sq) => (sq && !taken.has(sq.key) ? onToggle(sq) : undefined)}
          bottomInset={0}
          marks={marks}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.lg }}>
        <Key color={NEEDS_REPORT.solid} text={t("admin.requests.pickedKey")} />
        {asked.length > 0 ? <Key color={ASKED} text={t("admin.requests.asked")} /> : null}
      </View>
      <StateLegend />
    </View>
  );
}

function Key({ color, text }: { color: string; text: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
      <View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 2, borderColor: "#FFFFFF", backgroundColor: color }} />
      <AppText variant="caption">{text}</AppText>
    </View>
  );
}
