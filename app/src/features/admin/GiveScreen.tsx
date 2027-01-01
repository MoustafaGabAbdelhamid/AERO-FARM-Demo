// Admin: give parcels of one farm to a person, on a map and a list that work together. A parcel pressed on one
// is chosen on both. Farm owners get single parcels; moderators and inspectors can also get the whole farm.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { ChoiceMark, List, ListRow } from "@/components/List";
import { LoadingScreen, Skeleton } from "@/components/Motion";
import { ParcelPicture } from "@/components/ParcelPicture";
import { PickField } from "@/components/PickField";
import { showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { mapStyle, radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import type { MapParcel } from "@/features/moderator/components/farmMapShared";
import { useParcelOwners } from "@/features/moderator/useParcelOwners";
import { areaLabelValues } from "@/lib/geo";
import { shown } from "@/lib/names";
import { useColors } from "@/lib/settings";
import { useWide } from "@/lib/useWide";
import { adminRepo, type Person } from "./adminRepo";

export function GiveScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const person = people.data?.find((p) => p.id === id);
  if (people.isPending) return <LoadingScreen />;
  if (people.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void people.refetch()} />;
  if (!person) return <StateMessage icon="notFound" title={t("admin.person.notFound")} body=" " />;
  return <GivePage person={person} />;
}

function GivePage({ person }: { person: Person }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const queryClient = useQueryClient();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data?.filter((f) => !f.archivedAt) ?? [];
  const given = useQuery({ queryKey: ["admin", "assignments", person.id], queryFn: () => adminRepo.assignments(person.id) });
  const fields = useFields().data ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const [chosenFarm, setFarm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const farmId = chosenFarm ?? farms[0]?.id ?? null;
  const owners = useParcelOwners(farmId ?? "", !!farmId).data;
  const forOwner = person.role === "farm_owner";

  const hasWhole = !!given.data?.some((a) => a.farmId === farmId && !a.parcelId);
  const theirs = new Set(given.data?.flatMap((a) => (a.parcelId ? [a.parcelId] : [])));
  const here = fields.filter((f) => f.farmId === farmId).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const has = (parcel: string) => hasWhole || theirs.has(parcel);
  const left = here.filter((p) => !has(p.id));
  const free = left.filter((p) => !owners?.has(p.id));
  const chosen = whole ? left.map((p) => p.id) : picked;
  // Two owners of one parcel are allowed (a family), but never by mistake.
  const taken = forOwner ? chosen.filter((p) => owners?.has(p)) : [];
  const namesOf = (parcel: string) => (owners?.get(parcel) ?? []).map(shown).join(", ");

  const toggle = (parcel: string) => {
    if (has(parcel)) return;
    // One pressed while the whole farm is chosen: the others stay chosen, one by one.
    const now = whole ? left.map((p) => p.id) : picked;
    setWhole(false);
    setPicked(now.includes(parcel) ? now.filter((p) => p !== parcel) : [...now, parcel]);
  };
  const choose = (ids: string[]) => {
    setWhole(false);
    setPicked(ids);
  };

  const give = async () => {
    if (!farmId) return;
    setBusy(true);
    setFailed(false);
    try {
      await adminRepo.assignMany(person.id, farmId, whole ? null : picked);
      await queryClient.invalidateQueries({ queryKey: ["admin", "assignments", person.id] });
      await queryClient.invalidateQueries({ queryKey: ["parcelOwners", farmId] });
      showToast({ text: t("admin.saved") });
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: "/admin/person/[id]", params: { id: person.id } });
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const onMap: MapParcel[] = here.map((p) => {
    const on = chosen.includes(p.id);
    const owned = !on && (has(p.id) || !!owners?.has(p.id));
    return {
      id: p.id,
      name: p.name,
      boundary: p.boundary,
      status: "noData",
      paint: { solid: on ? mapStyle.chosen : owned ? mapStyle.given : mapStyle.line, border: mapStyle.line },
      opacity: on ? 0.66 : owned ? 0.55 : 0.12,
      strong: on,
      chosen: on,
      sub: namesOf(p.id) || undefined,
    };
  });

  const map = onMap.length ? <FarmMap key={farmId} farmId={farmId ?? undefined} parcels={onMap} onPressParcel={toggle} /> : <Skeleton height={wide ? 600 : 280} />;
  const key = [
    { text: t("admin.give.free"), color: colors.sunk },
    { text: t("admin.give.chosen"), color: mapStyle.chosen },
    { text: t("admin.give.owned"), color: mapStyle.given },
  ];
  const ready = !!farmId && !hasWhole && (whole || picked.length > 0) && !!given.data;
  const label = whole ? t("admin.person.giveFarm") : picked.length === 0 ? t("admin.person.add") : taken.length ? t("admin.second.yes") : t("admin.person.giveParcels", { count: picked.length });

  const list = (
    <>
      <AppText variant="secondary">{`${shown(person.fullName)} · ${t(`account.role.${person.role}`)}`}</AppText>
      <PickField
        label={t("admin.person.farm")}
        title={t("admin.person.chooseFarm")}
        placeholder={t("admin.person.chooseFarm")}
        value={farmId}
        onChange={(v) => {
          setFarm(v);
          setPicked([]);
          setWhole(false);
        }}
        choices={farms.map((f) => ({ value: f.id, label: f.name }))}
      />
      {hasWhole ? (
        <AppText variant="secondary">{t("admin.person.hasWholeFarm")}</AppText>
      ) : left.length === 0 && here.length > 0 ? (
        <AppText variant="secondary">{t("admin.person.allTaken")}</AppText>
      ) : (
        <ButtonRow>
          {/* An owner gets the parcels there are now; the others also get what is added later. */}
          <Button label={t("admin.person.wholeFarm")} kind={whole ? "soft" : "secondary"} small onPress={() => (forOwner ? choose(left.map((p) => p.id)) : (setPicked([]), setWhole(!whole)))} />
          {forOwner && free.length > 0 && free.length < left.length ? <Button label={t("admin.give.onlyFree", { count: free.length })} kind="secondary" small onPress={() => choose(free.map((p) => p.id))} /> : null}
        </ButtonRow>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.lg }}>
        {key.map((k) => (
          <View key={k.text} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <View style={{ width: 14, height: 14, borderRadius: 4, borderWidth: 1, borderColor: colors.fieldBorder, backgroundColor: k.color }} />
            <AppText variant="caption">{k.text}</AppText>
          </View>
        ))}
      </View>
      <List>
        {here.map((p) => {
          const on = chosen.includes(p.id);
          const words = has(p.id) ? t("admin.give.theirs") : namesOf(p.id) || t("admin.give.noOwner");
          return (
            <ListRow
              key={p.id}
              role="checkbox"
              title={p.name}
              sub={`${t("admin.farms.feddan", { value: areaLabelValues(p.areaHa).feddan.toFixed(1) })} · ${words}`}
              lead={
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <ChoiceMark on={on || has(p.id)} />
                  <ParcelPicture field={p} size={40} plain />
                </View>
              }
              selected={on}
              onPress={has(p.id) ? undefined : () => toggle(p.id)}
            />
          );
        })}
      </List>
    </>
  );

  const foot = (
    <View style={{ gap: space.sm, padding: space.lg, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      {taken.length > 0 ? <Banner tone="warning" title={t("admin.second.title", { count: taken.length })} body={`${taken.map((p) => `${shown(here.find((x) => x.id === p)?.name ?? "")}: ${namesOf(p)}`).join("\n")}\n${t("admin.second.body")}`} /> : null}
      {failed ? <Banner tone="danger" title={t("admin.person.assignFailed")} /> : null}
      <ButtonRow>
        <Button label={label} onPress={() => void give()} disabled={busy || !ready} />
      </ButtonRow>
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: wide ? "row" : "column", gap: wide ? space.lg : 0, padding: wide ? space.xl : 0, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("admin.person.add") }} />
      <View style={[{ overflow: "hidden" }, wide ? { flex: 1, borderRadius: radius.card } : { height: 280 }]}>{map}</View>
      <View style={wide ? { width: 400, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, overflow: "hidden" } : { flex: 1 }}>
        <FormScroll contentContainerStyle={{ padding: space.lg, gap: space.md }}>{list}</FormScroll>
        {foot}
      </View>
    </View>
  );
}
