// Admin: ask an inspector for reports, in two steps. First tap the 10 m squares to visit (each one is a
// report), then say how many photos each needs. Only parcels that the inspector can see can be chosen.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button, IconButton } from "@/components/Button";
import { ChoiceChips, Stepper } from "@/components/Form";
import { Banner } from "@/components/Label";
import { Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateLegend } from "@/components/StateLegend";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { NEEDS_REPORT } from "@/constants/labels";
import { colors, mapStyle, space } from "@/constants/theme";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { useFields, useFieldSquares } from "@/features/fields/hooks";
import type { Field, FieldSquare } from "@/features/fields/types";
import { isOpen } from "@/features/inspector/requestStyle";
import { inspectionsRepo, type ReportRequest } from "@/features/inspector/inspectionsRepo";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { groupFarms } from "@/features/moderator/farms";
import { adminRepo } from "./adminRepo";
import { useRequestsOf } from "./InspectorRequests";
import { shown } from "@/lib/names";

type Pick = { parcel: Field; square: FieldSquare; photos: number };
const USUAL_PHOTOS = 3;
const MAX_PHOTOS = 10;

export function AskScreen({ inspectorId }: { inspectorId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const access = useQuery({ queryKey: ["admin", "assignments", inspectorId], queryFn: () => adminRepo.assignments(inspectorId) });
  const fields = useFields();
  const requests = useRequestsOf(inspectorId);
  const [farmId, setFarmId] = useState<string | null>(null);
  const [parcelId, setParcelId] = useState<string | null>(null); // the parcel whose squares are open
  const [picks, setPicks] = useState<Pick[]>([]);
  const [step, setStep] = useState<"squares" | "photos">("squares");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (people.isPending || access.isPending || fields.isPending || requests.isPending) return <LoadingScreen map />;
  const inspector = people.data?.find((p) => p.id === inspectorId);
  if (people.isError || access.isError || fields.isError || requests.isError || !inspector)
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} />;

  // Whole farms given to the inspector, and single parcels.
  const reachable = fields.data.filter((f) => access.data.some((a) => (a.parcelId ? a.parcelId === f.id : a.farmId === f.farmId)));
  const farms = groupFarms(fields.data).filter((farm) => farm.parcels.some((p) => reachable.includes(p)));
  const farm = farms.find((f) => f.id === farmId) ?? farms[0];
  const parcel = reachable.find((p) => p.id === parcelId);
  if (!farm) return <StateMessage icon="fields" title="" body={t("admin.requests.noAccess")} />;

  const toggle = (p: Field, square: FieldSquare) =>
    setPicks((list) => {
      const same = (x: Pick) => x.parcel.id === p.id && x.square.key === square.key;
      return list.some(same) ? list.filter((x) => !same(x)) : [...list, { parcel: p, square, photos: USUAL_PHOTOS }];
    });

  const ask = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const made = await inspectionsRepo.requestReports(
        inspectorId,
        picks.map((p) => ({ parcelId: p.parcel.id, x: p.square.x, y: p.square.y, photos: p.photos })),
      );
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      showToast({ text: t("admin.requests.made", { count: made }) });
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: "/admin/person/[id]", params: { id: inspectorId } });
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  if (step === "photos")
    return (
      <View style={{ flex: 1, backgroundColor: colors.page }}>
        <Stack.Screen options={{ title: t("admin.requests.askFor") }} />
        <ScrollView contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
          <AppText variant="section" accessibilityRole="header">
            {t("admin.requests.who")}
          </AppText>
          <List>
            <ListRow title={inspector.fullName} sub={t(`account.role.${inspector.role}`)} lead={<Lead icon="account" />} />
          </List>
          <AppText variant="section" accessibilityRole="header">
            {t("admin.requests.howMany")}
          </AppText>
          <List>
            {picks.map((p) => (
              <View key={`${p.parcel.id}-${p.square.key}`} style={{ gap: space.sm, padding: space.lg }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <AppText variant="bodyStrong">{p.parcel.name}</AppText>
                    <StatusChip status={p.square.status} size="sm" />
                  </View>
                  <IconButton icon="close" size={20} color={colors.textSecondary} label={t("admin.requests.remove", { name: shown(p.parcel.name) })} onPress={() => toggle(p.parcel, p.square)} />
                </View>
                <Stepper
                  value={p.photos}
                  min={1}
                  max={MAX_PHOTOS}
                  fewer={t("admin.requests.fewer")}
                  more={t("admin.requests.more")}
                  onChange={(n) => setPicks((list) => list.map((x) => (x === p ? { ...x, photos: n } : x)))}
                />
              </View>
            ))}
          </List>
          {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
        </ScrollView>
        <BottomBar>
          <Button label={t("common.goBack")} kind="secondary" onPress={() => setStep("squares")} />
          <Button label={t("admin.requests.ask", { count: picks.length })} icon="send" onPress={() => void ask()} disabled={busy || picks.length === 0} />
        </BottomBar>
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("admin.requests.askFor") }} />
      <View style={{ flex: 1, minHeight: 240 }}>
        {parcel ? (
          <SquareMap
            key={parcel.id}
            parcel={parcel}
            picked={picks.filter((p) => p.parcel.id === parcel.id).map((p) => p.square)}
            asked={requests.data.filter((r) => r.parcelId === parcel.id && isOpen(r))}
            onToggle={(square) => toggle(parcel, square)}
          />
        ) : (
          <FarmMap
            key={farm.id}
            parcels={farm.parcels.map((f) => ({
              id: f.id,
              name: f.name,
              boundary: f.boundary,
              status: f.status.today,
              outlineOnly: !reachable.includes(f),
              tappable: reachable.includes(f),
              badge: picks.filter((p) => p.parcel.id === f.id).length || undefined,
            }))}
            onPressParcel={setParcelId}
          />
        )}
      </View>
      <View style={{ gap: space.md, padding: space.lg }}>
        {parcel ? null : farms.length > 1 ? <ChoiceChips value={farm.id} onChange={setFarmId} choices={farms.map((f) => ({ value: f.id, label: f.name }))} /> : null}
        <View style={{ gap: 2 }}>
          <AppText variant="section">{t(parcel ? "admin.requests.tapSquares" : "admin.requests.tapParcel")}</AppText>
          <AppText variant="secondary" accessibilityLiveRegion="polite">
            {t("admin.requests.chosen", { count: picks.length })}
          </AppText>
        </View>
        {parcel ? <Button label={t("admin.requests.backToFarm")} icon="fields" kind="soft" small inline onPress={() => setParcelId(null)} /> : null}
        {parcel && requests.data.some((r) => r.parcelId === parcel.id && isOpen(r)) ? <AppText variant="caption">{t("admin.requests.asked")}</AppText> : null}
        <StateLegend />
      </View>
      <BottomBar>
        <Button label={t("admin.requests.next")} onPress={() => setStep("photos")} disabled={picks.length === 0} />
      </BottomBar>
    </View>
  );
}

/** One parcel's 10 m squares in their colours. The chosen ones are blue; those already asked can't be chosen. */
function SquareMap({ parcel, picked, asked, onToggle }: { parcel: Field; picked: FieldSquare[]; asked: ReportRequest[]; onToggle: (sq: FieldSquare) => void }) {
  const { t } = useTranslation();
  const squares = useFieldSquares(parcel.id);
  if (squares.isPending) return <LoadingScreen map />;
  if (squares.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void squares.refetch()} />;
  if (squares.data.length === 0) return <StateMessage icon="oldData" title="" body={t("admin.requests.noSquares")} />;
  const taken = new Set(asked.map((r) => r.squareKey));
  return (
    <FieldMap
      field={parcel}
      squares={squares.data}
      selected={null}
      onSelect={(sq) => (sq && !taken.has(sq.key) ? onToggle(sq) : undefined)}
      bottomInset={0}
      marks={[
        ...asked.flatMap((r) => (r.square ? [{ key: r.id, corners: r.square, color: mapStyle.asked }] : [])),
        ...picked.map((sq) => ({ key: sq.key, corners: sq.corners, color: NEEDS_REPORT.solid })),
      ]}
    />
  );
}
