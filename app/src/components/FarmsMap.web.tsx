// The website's map of every farm. A press on a farm's marker zooms to its parcels; a press on a parcel
// opens it; "All farms" goes back.
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { fonts, mapStyle } from "@/constants/theme";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { middleOf } from "@/features/moderator/components/farmMapShared";
import type { LatLng } from "@/lib/geo";
import { shown } from "@/lib/names";
import { AppText } from "./AppText";
import { Button } from "./Button";
import type { FarmOnMap, FarmsMapProps } from "./farmsMapShared";
import { Icon } from "./Icon";
import { TileMap } from "./TileMap";

export function FarmsMap({ farms, onOpenParcel }: FarmsMapProps) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string | null>(null);
  const farm = farms.find((f) => f.id === chosen);
  // The frame follows the borders, not every new list with the same parcels in it.
  const borders = JSON.stringify(farms.map((f) => f.parcels.map((p) => p.boundary)));
  const points = useMemo(() => (JSON.parse(borders) as LatLng[][][]).flat(2), [borders]);

  if (farm)
    return (
      <View style={{ flex: 1 }}>
        <FarmMap key={farm.id} farmId={farm.id} parcels={farm.parcels} onPressParcel={onOpenParcel} />
        <View style={{ position: "absolute", top: 12, start: 12 }}>
          <Button label={t("admin.dash.allFarms")} icon="fields" kind="secondary" small inline onPress={() => setChosen(null)} />
        </View>
      </View>
    );
  return (
    <TileMap points={points} farthest={4} margin={64}>
      {(at) =>
        // Where something waits is drawn last, on top of the others.
        [...farms].sort((a, b) => (a.count ?? 0) - (b.count ?? 0)).map((f) => {
          if (!f.parcels.length) return null;
          const { x, y } = at(middleOf(f.parcels.flatMap((p) => p.boundary)));
          return <Marker key={f.id} farm={f} x={x} y={y} onPress={() => setChosen(f.id)} />;
        })
      }
    </TileMap>
  );
}

function Marker({ farm, x, y, onPress }: { farm: FarmOnMap; x: number; y: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={farm.says} style={{ position: "absolute", left: x, top: y, alignItems: "center", gap: 5, transform: [{ translateX: "-50%" }, { translateY: -20 }] }}>
      <View style={{ minWidth: 40, height: 40, paddingHorizontal: 6, borderRadius: 20, borderWidth: 3, borderColor: mapStyle.line, alignItems: "center", justifyContent: "center", backgroundColor: farm.count && !farm.calm ? mapStyle.care : mapStyle.quiet }}>
        {farm.count ? (
          <AppText variant="bodyStrong" color={mapStyle.tagText}>
            {String(farm.count)}
          </AppText>
        ) : (
          <Icon name={farm.icon ?? (farm.count === 0 ? "gotIt" : "noData")} size={18} color={mapStyle.tagText} />
        )}
      </View>
      <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, backgroundColor: mapStyle.tag }}>
        <AppText color={mapStyle.tagText} style={{ fontFamily: fonts.semibold, fontSize: 13, lineHeight: 20 }} numberOfLines={1}>
          {shown(farm.name)}
        </AppText>
      </View>
    </Pressable>
  );
}
