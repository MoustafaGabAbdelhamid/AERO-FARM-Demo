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
import { ChoiceMark, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { PickField } from "@/components/PickField";
import { showToast } from "@/components/Popup";
import { StateLegend } from "@/components/StateLegend";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { colors, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import type { Field, FieldSquare } from "@/features/fields/types";
import { SquarePicker } from "@/features/fields/components/SquarePicker";
import { isOpen, isToDo } from "@/features/inspector/requestStyle";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { groupFarms } from "@/features/moderator/farms";
import { adminRepo } from "./adminRepo";
import { useAllRequests } from "./ReportsScreen";
import { shown } from "@/lib/names";

type Pick = { parcel: Field; square: FieldSquare; photos: number };
const USUAL_PHOTOS = 3;
const MAX_PHOTOS = 10;

export function AskScreen({ inspectorId }: { inspectorId?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const access = useQuery({ queryKey: ["admin", "assignments", inspectorId], queryFn: () => adminRepo.assignments(inspectorId!), enabled: !!inspectorId });
  const fields = useFields();
  const requests = useAllRequests();
  const [chosen, setChosen] = useState<string | null>(inspectorId ?? null);
  const [farmId, setFarmId] = useState<string | null>(null);
  const [parcelId, setParcelId] = useState<string | null>(null); // the parcel whose squares are open
  const [picks, setPicks] = useState<Pick[]>([]);
  const [step, setStep] = useState<"squares" | "photos">("squares");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const pickedParcels = [...new Set(picks.map((p) => p.parcel.id))].sort();
  // Who may go to every chosen parcel?
  const who = useQuery({
    queryKey: ["admin", "canVisit", ...pickedParcels],
    enabled: step === "photos",
    queryFn: async () => {
      const lists = await Promise.all(pickedParcels.map(adminRepo.whoCanVisit));
      return (lists[0] ?? []).filter((p) => lists.every((l) => l.some((x) => x.id === p.id)));
    },
  });

  if (people.isPending || (inspectorId && access.isPending) || fields.isPending || requests.isPending) return <LoadingScreen map />;
  const inspector = people.data?.find((p) => p.id === inspectorId);
  if (people.isError || access.isError || fields.isError || requests.isError || (inspectorId && !inspector))
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} />;

  // Whole farms given to the inspector, and single parcels. Without an inspector yet: everything.
  const reachable = fields.data.filter((f) => !inspectorId || access.data?.some((a) => (a.parcelId ? a.parcelId === f.id : a.farmId === f.farmId)));
  // Squares that this inspector is already asked for (without one: that anybody is) can't be asked again.
  const asked = requests.data.filter((r) => isOpen(r) && (!inspectorId || r.inspectorId === inspectorId));
  const goes = who.data?.find((p) => p.id === chosen)?.id ?? (who.data?.length === 1 ? who.data[0].id : null);
  const farms = groupFarms(fields.data).filter((farm) => farm.parcels.some((p) => reachable.includes(p)));
  const farm = farms.find((f) => f.id === farmId) ?? farms[0];
  const parcel = reachable.find((p) => p.id === parcelId);
  if (!farm) return <StateMessage icon="fields" title="" body={t(inspectorId ? "admin.requests.noAccess" : "admin.farms.emptyBody")} />;

  const toggle = (p: Field, square: FieldSquare) =>
    setPicks((list) => {
      const same = (x: Pick) => x.parcel.id === p.id && x.square.key === square.key;
      return list.some(same) ? list.filter((x) => !same(x)) : [...list, { parcel: p, square, photos: USUAL_PHOTOS }];
    });

  const ask = async () => {
    if (!goes) return;
    setBusy(true);
    setFailed(false);
    try {
      const made = await inspectionsRepo.requestReports(
        goes,
        [...new Set(picks.map((p) => p.parcel.name))].join(", "),
        picks.map((p) => ({ parcelId: p.parcel.id, x: p.square.x, y: p.square.y, photos: p.photos })),
      );
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      showToast({ text: t("admin.requests.made", { count: made }) });
      if (router.canGoBack()) router.back();
      else router.replace("/reports");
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
          {who.isError ? (
            <Banner tone="danger" title={t("admin.loadError")} body={t("admin.loadErrorBody")} />
          ) : who.data?.length === 0 ? (
            <Banner tone="warning" title={t("suggest.nobody")} body={t("admin.requests.nobodyBody")} />
          ) : (
            <List>
              {(who.data ?? []).map((p) => (
                <ListRow
                  key={p.id}
                  role="radio"
                  title={p.name}
                  sub={t("suggest.openRequests", { count: requests.data.filter((r) => r.inspectorId === p.id && isToDo(r)).length })}
                  lead={<ChoiceMark on={goes === p.id} one />}
                  selected={goes === p.id}
                  onPress={() => setChosen(p.id)}
                />
              ))}
            </List>
          )}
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
          <Button label={t("admin.requests.ask", { count: picks.length })} icon="send" onPress={() => void ask()} disabled={busy || !goes || picks.length === 0} />
        </BottomBar>
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("admin.requests.askFor") }} />
      <View style={{ flex: 1, minHeight: 240 }}>
        {parcel ? (
          <SquarePicker
            key={parcel.id}
            parcel={parcel}
            picked={picks.filter((p) => p.parcel.id === parcel.id).map((p) => p.square)}
            asked={asked.filter((r) => r.parcelId === parcel.id)}
            onToggle={(square) => toggle(parcel, square)}
          />
        ) : (
          <FarmMap
            farmId={farm.id}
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
        {parcel ? null : farms.length > 4 ? <PickField label={t("admin.person.farm")} placeholder={t("admin.person.chooseFarm")} value={farm.id} onChange={setFarmId} choices={farms.map((f) => ({ value: f.id, label: f.name }))} /> : farms.length > 1 ? <ChoiceChips value={farm.id} onChange={setFarmId} choices={farms.map((f) => ({ value: f.id, label: f.name }))} /> : null}
        <View style={{ gap: 2 }}>
          <AppText variant="section">{t(parcel ? "admin.requests.tapSquares" : "admin.requests.tapParcel")}</AppText>
          <AppText variant="secondary" accessibilityLiveRegion="polite">
            {t("admin.requests.chosen", { count: picks.length })}
          </AppText>
        </View>
        {parcel ? <Button label={t("admin.requests.backToFarm")} icon="fields" kind="soft" small inline onPress={() => setParcelId(null)} /> : null}
        {parcel && asked.some((r) => r.parcelId === parcel.id) ? <AppText variant="caption">{t("admin.requests.asked")}</AppText> : null}
        <StateLegend />
      </View>
      <BottomBar>
        <Button label={t("admin.requests.next")} onPress={() => setStep("photos")} disabled={picks.length === 0} />
      </BottomBar>
    </View>
  );
}
