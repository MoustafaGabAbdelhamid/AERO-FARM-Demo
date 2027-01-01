// The farm owner's page on a computer: one large map, and beside it each parcel with what to do. No
// scores, forecasts or charts.
import { useQueries } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { CloudsTag } from "@/components/CloudsTag";
import { FarmsMap } from "@/components/FarmsMap";
import { List } from "@/components/List";
import { MOST_WITH_SQUARES, ParcelPicture } from "@/components/ParcelPicture";
import { showToast } from "@/components/Popup";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention } from "@/constants/labels";
import { radius, space } from "@/constants/theme";
import { useAlerts } from "@/features/alerts/alertsStore";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import type { Farm } from "@/features/moderator/farms";
import { isStale } from "@/lib/dates";
import { shown } from "@/lib/names";
import { onEnter } from "@/lib/onEnter";
import { useColors } from "@/lib/settings";
import { todoSentence } from "./advice";
import { LookFirst } from "./components/LookFirst";
import { fieldsRepo } from "./fieldsRepo";
import type { Field } from "./types";

export function OwnerWide({ parcels, farms }: { parcels: Field[]; farms: Farm[] }) {
  const router = useRouter();
  const { t } = useTranslation();
  const open = (id: string) => router.push({ pathname: "/field/[id]", params: { id } });
  // The 10 m squares of each parcel, as the parcel's own page shows them.
  const squares = useQueries({
    queries: (farms.length === 1 && parcels.length <= MOST_WITH_SQUARES ? parcels.filter((p) => p.status.today !== "noData") : []).map((p) => ({
      queryKey: ["fields", p.id, "squares", "latest"],
      queryFn: () => fieldsRepo.squares(p.id),
    })),
  }).flatMap((q) => q.data ?? []);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.lg }}>
      <View style={{ flex: 8, height: 620, borderRadius: radius.card, overflow: "hidden" }}>
        {farms.length === 1 ? (
          <FarmMap farmId={farms[0].id} squares={squares} parcels={farms[0].parcels.map((p) => ({ id: p.id, name: p.name, boundary: p.boundary, status: p.status.today }))} onPressParcel={open} />
        ) : (
          <FarmsMap
            farms={farms.map((farm) => {
              const count = farm.parcels.filter((p) => needsAttention(p.status.today)).length;
              return {
                id: farm.id,
                name: farm.name,
                parcels: farm.parcels.map((p) => ({ id: p.id, name: p.name, boundary: p.boundary, status: p.status.today })),
                count,
                says: t("owner.farmNeeds", { name: shown(farm.name), count }),
              };
            })}
            onOpenParcel={open}
          />
        )}
      </View>
      <View style={{ flex: 5 }}>
        <List>
          {parcels.map((p) => (
            <ParcelRow key={p.id} parcel={p} farmName={farms.length > 1 ? p.farmName : undefined} withSquares={parcels.length <= MOST_WITH_SQUARES} onOpen={() => open(p.id)} />
          ))}
        </List>
      </View>
    </View>
  );
}

function ParcelRow({ parcel, farmName, withSquares, onOpen }: { parcel: Field; farmName?: string; withSquares: boolean; onOpen: () => void }) {
  const colors = useColors();
  const { t } = useTranslation();
  const { fresh, markDone, undoDone } = useAlerts();
  const needsMe = needsAttention(parcel.status.today);
  const alerts = fresh.filter((a) => a.field.id === parcel.id);
  const finish = () => {
    alerts.forEach((a) => markDone(a.id));
    showToast({ text: t("alerts.movedToDone"), action: t("alerts.undo"), onAction: () => alerts.forEach((a) => undoDone(a.id)) });
  };
  return (
    <View role="group" aria-label={shown(parcel.name)} style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md, padding: space.lg }}>
      <ParcelPicture field={parcel} size={44} withSquares={withSquares} />
      <View style={{ flex: 1, gap: 6, alignItems: "flex-start" }}>
        <Pressable role="link" onPress={onOpen} {...onEnter(onOpen)} style={{ alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
          <View style={{ flexGrow: 1 }}>
            <AppText variant="bodyStrong" color={colors.brand}>
              {parcel.name}
            </AppText>
            {farmName ? <AppText variant="caption">{farmName}</AppText> : null}
          </View>
          <CloudsTag clouds={parcel.clouds} />
          <StatusChip status={parcel.status.today} size="sm" />
        </Pressable>
        {needsMe && isStale(parcel.updatedAt) ? <LookFirst updatedAt={parcel.updatedAt} /> : null}
        <AppText variant="secondary">{needsMe ? todoSentence(t, parcel) : t(parcel.updatedAt ? "owner.nothingNow" : "owner.firstPicture")}</AppText>
        {alerts.length > 0 ? <Button label={t("alerts.didIt")} icon="gotIt" kind="secondary" small inline hint={shown(parcel.name)} onPress={finish} /> : null}
      </View>
    </View>
  );
}
