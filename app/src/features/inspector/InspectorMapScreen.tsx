// The inspector's map: a farm with the squares to visit. Tap a parcel to open what to do there first.
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWindowDimensions, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { ChoiceChips } from "@/components/Form";
import { Lead } from "@/components/List";
import { MapNote } from "@/components/MapParts";
import { LoadingScreen } from "@/components/Motion";
import { useOfflineLine } from "@/components/OfflineLine";
import { PickField } from "@/components/PickField";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { useSettings, useColors } from "@/lib/settings";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { groupFarms } from "@/features/moderator/farms";
import { useMyRequests } from "./hooks";
import { StatusLabel } from "./StatusLabel";
import { byWhatIsFirst, isToDo, requestForParcel, squareNumbers, useRequestStyle } from "./requestStyle";
import { useTapHint } from "@/lib/tapHint";

export function InspectorMapScreen() {
  const { hint, tapped } = useTapHint("parcel");
  const requestStyle = useRequestStyle();
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const focused = useIsFocused();
  const line = useOfflineLine();
  const { dark } = useSettings();
  const { height } = useWindowDimensions();
  const params = useLocalSearchParams<{ farm?: string }>();
  const fields = useFields();
  const requests = useMyRequests();
  const farms = useMemo(() => groupFarms(fields.data ?? []), [fields.data]);
  const all = useMemo(() => [...(requests.data ?? [])].sort(byWhatIsFirst), [requests.data]);
  const [picked, setPicked] = useState<string | null>(null);

  if (fields.isPending || requests.isPending) return <LoadingScreen map />;
  if (fields.isError || requests.isError)
    return (
      <View style={{ flex: 1, backgroundColor: colors.page }}>
        <StateMessage
          icon="offline"
          title={t("inspect.loadErrorTitle")}
          body={t("inspect.loadErrorBody")}
          actionLabel={t("common.retry")}
          onAction={() => {
            void fields.refetch();
            void requests.refetch();
          }}
        />
      </View>
    );
  // The farm that was tapped, else the one from the link, else the one with the first thing to do.
  const farm = farms.find((f) => f.id === (picked ?? params.farm)) ?? farms.find((f) => f.id === all[0]?.farmId) ?? farms[0];
  if (!farm || all.length === 0)
    return (
      <View style={{ flex: 1, backgroundColor: colors.page }}>
        <StateMessage icon="report" title={t("inspect.noneTitle")} body={t("inspect.noneBody")} />
      </View>
    );

  const here = all.filter((r) => r.farmId === farm.id);
  const first = here.find(isToDo);
  const open = (id: string) => router.push({ pathname: "/inspect/[id]", params: { id } });
  const mapHeight = Math.max(260, height * 0.58);

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      {focused ? <StatusBar style={line && !dark ? "dark" : "light"} /> : null}
      <View style={{ height: mapHeight }}>
        <FarmMap
          farmId={farm.id}
          parcels={farm.parcels.map((p) => ({
            id: p.id,
            name: p.name,
            boundary: p.boundary,
            status: "noData",
            outlineOnly: true, // never the model's result
            tappable: here.some((r) => r.parcelId === p.id),
          }))}
          marks={here.flatMap((r) => (r.square ? [{ key: r.id, corners: r.square, color: requestStyle[r.status].solid }] : []))}
          onPressParcel={(id) => {
            const r = requestForParcel(here, id);
            if (!r) return;
            tapped();
            open(r.id);
          }}
          showMe
          bottomInset={20} // under the list below
        />
        {hint && here.length > 0 ? <MapNote icon="tapHint" text={t("inspect.mapHint")} bottom={20} /> : null}
      </View>
      <View style={{ flex: 1, marginTop: -20, padding: space.lg, gap: space.md, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: colors.page }}>
        {farms.length > 4 ? <PickField label={t("admin.person.farm")} placeholder={t("admin.person.chooseFarm")} value={farm.id} onChange={setPicked} choices={farms.map((f) => ({ value: f.id, label: f.name }))} /> : farms.length > 1 ? <ChoiceChips value={farm.id} onChange={setPicked} choices={farms.map((f) => ({ value: f.id, label: f.name }))} /> : null}
        {first ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <Lead icon={first.status === "rejected" ? "redo" : "notFound"} tone={first.status === "rejected" ? "danger" : "info"} size={52} />
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="section" numberOfLines={1}>
                  {first.square ? t("inspect.placeSquare", { name: first.parcelName, n: squareNumbers(all).get(first.id) }) : first.parcelName}
                </AppText>
                <StatusLabel status={first.status} />
              </View>
            </View>
            <ButtonRow>
              <Button label={t("inspect.openRequest")} onPress={() => open(first.id)} />
            </ButtonRow>
          </>
        ) : (
          <AppText variant="secondary">{t("top.inspector.visits", { count: 0 })}</AppText>
        )}
      </View>
    </View>
  );
}
