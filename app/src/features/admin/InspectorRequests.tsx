// Admin, on an inspector's page: ask him for reports. For each parcel (only ones he has access to)
// the admin taps the exact 10 m square on its map. How many photos each report needs; see each request's state; cancel one
// he hasn't answered yet, or delete an answered one with its reports.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, ChoiceChips, Notice } from "@/components/Form";
import { Icon } from "@/components/Icon";
import { StateLegend } from "@/components/StateLegend";
import { STATUS, stateOf } from "@/constants/labels";
import { colors, fonts, radius, space, touch } from "@/constants/theme";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useField, useFieldSquares } from "@/features/fields/hooks";
import type { FieldSquare } from "@/features/fields/types";
import { inspectionsRepo, type ReportRequest } from "@/features/inspector/inspectionsRepo";
import { REQUEST_STYLE } from "@/features/inspector/requestStyle";
import { confirmAction } from "@/lib/confirm";
import type { Assignment } from "./adminRepo";

type Named = { id: string; name: string };
type ParcelRef = { id: string; farmId: string; name: string };

const MAP_HEIGHT = 300;
const PHOTO_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];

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
  const [picked, setPicked] = useState<Record<string, FieldSquare>>({}); // parcel -> its chosen square
  const [photos, setPhotos] = useState<number>(3);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "warning" | "success"; text: string } | null>(null);

  // The parcels he may see: whole farms given to him, and single parcels.
  const reachable = useMemo(() => {
    const wholeFarms = new Set(assignments.filter((a) => !a.parcelId).map((a) => a.farmId));
    const single = new Set(assignments.filter((a) => a.parcelId).map((a) => a.parcelId));
    return parcels.filter((p) => wholeFarms.has(p.farmId) || single.has(p.id));
  }, [assignments, parcels]);
  const open = new Set((requests.data ?? []).filter((r) => r.status !== "approved").map((r) => r.parcelId));
  const farmChoices = farms.filter((f) => reachable.some((p) => p.farmId === f.id));
  const parcelChoices = reachable
    .filter((p) => p.farmId === farmId && !open.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map((p) => ({ value: p.id, label: picked[p.id] ? `${p.name} ✓` : p.name }));
  const chosen = parcels.filter((p) => picked[p.id]);
  const unpick = (id: string) => setPicked(({ [id]: _gone, ...rest }) => rest);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["requests"] });

  const ask = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const made = await inspectionsRepo.requestReports(
        inspectorId,
        chosen.map((p) => ({ parcelId: p.id, x: picked[p.id].x, y: picked[p.id].y })),
        photos,
      );
      setPicked({});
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
                  {r.parcelName} · {r.farmName}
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
            {farmId ? (
              parcelChoices.length > 0 ? (
                <>
                  <ChoiceChips label={t("admin.requests.parcels")} value={parcelId} onChange={setParcelId} choices={parcelChoices} />
                  {parcelId ? (
                    <SquarePicker
                      key={parcelId}
                      parcelId={parcelId}
                      value={picked[parcelId] ?? null}
                      onPick={(sq) => setPicked((all) => ({ ...all, [parcelId]: sq }))}
                    />
                  ) : (
                    <AppText variant="secondary">{t("admin.requests.pickParcel")}</AppText>
                  )}
                </>
              ) : (
                <AppText variant="secondary">{t("admin.requests.allAsked")}</AppText>
              )
            ) : null}
            {chosen.length > 0 ? (
              <View style={{ gap: space.xs }}>
                <AppText variant="bodyStrong">{t("admin.requests.chosen")}</AppText>
                {chosen.map((p) => {
                  const sq = picked[p.id];
                  return (
                    <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                      <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: STATUS[sq.status].solid }} />
                      <AppText variant="body" style={{ flex: 1 }}>
                        {`${p.name} · ${t(`state.${stateOf(sq.status)}`)}`}
                      </AppText>
                      <Pressable
                        onPress={() => unpick(p.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`${t("admin.person.remove")}: ${p.name}`}
                        style={{ minWidth: touch.min, minHeight: touch.min, alignItems: "center", justifyContent: "center" }}
                      >
                        <Icon name="close" size={20} color={colors.textSecondary} weight="bold" />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}
            <ChoiceChips
              label={t("admin.requests.photosNeeded")}
              value={photos}
              onChange={setPhotos}
              choices={PHOTO_CHOICES.map((n) => ({ value: n, label: String(n) }))}
            />
            <View style={{ flexDirection: "row" }}>
              <Button
                label={t("admin.requests.ask", { count: chosen.length })}
                icon="camera"
                onPress={() => void ask()}
                disabled={chosen.length === 0 || busy}
              />
            </View>
          </>
        )}
      </View>
    </Card>
  );
}

/** The parcel's map with its 10 m squares in their colours: tap the one to report on. */
function SquarePicker({ parcelId, value, onPick }: { parcelId: string; value: FieldSquare | null; onPick: (sq: FieldSquare) => void }) {
  const { t } = useTranslation();
  const field = useField(parcelId);
  const squares = useFieldSquares(parcelId);
  if (field.isError || squares.isError) return <Notice tone="warning" text={t("admin.loadErrorBody")} />;
  if (!field.data || !squares.data) return <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, backgroundColor: colors.placeholder }} />;
  if (squares.data.length === 0) return <Notice text={t("admin.requests.noSquares")} />;
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="secondary">{t("admin.requests.tapSquare")}</AppText>
      <View style={{ height: MAP_HEIGHT, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
        <FieldMap field={field.data} squares={squares.data} selected={value} onSelect={(sq) => (sq ? onPick(sq) : undefined)} bottomInset={0} />
      </View>
      <StateLegend />
    </View>
  );
}
