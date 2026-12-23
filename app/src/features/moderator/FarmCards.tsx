// Farm cards (moderator and farm owner homes): each farm as one shape on a small satellite map with its
// name in the middle, its size, and a bar showing how much of its area is in each condition this
// week. Tapping a card opens the Farm screen.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";
import { STATUS } from "@/constants/labels";
import { colors, fonts, radius, space } from "@/constants/theme";
import { areaLabelValues } from "@/lib/geo";
import { FarmMap } from "./components/FarmMap";
import { areaByState, feddan, type Farm } from "./farms";

const CARD_MAP_HEIGHT = 170;

/** One part of a farm card's bar: its colour, its size, and the words under the bar. */
export type BarPart = { key: string; color: string; value: number; text: string };
export type Bar = { caption: string; parts: BarPart[] };

/** bar: what the bar shows; by default how much of the area is in each condition this week. */
export function FarmCards({ farms, bar }: { farms: Farm[]; bar?: (farm: Farm) => Bar }) {
  const router = useRouter();
  return (
    <View style={{ gap: space.md }}>
      {farms.map((farm) => (
        <FarmCard key={farm.id} farm={farm} bar={bar} onPress={() => router.push({ pathname: "/farm", params: { id: farm.id } })} />
      ))}
    </View>
  );
}

function FarmCard({ farm, bar, onPress }: { farm: Farm; bar?: (farm: Farm) => Bar; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t("farms.open", { name: farm.name })}
      style={({ pressed }) => ({
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.pressed : colors.card,
        overflow: "hidden",
      })}
    >
      {/* A still picture: taps go to the card, not the map. */}
      <View pointerEvents="none" style={{ height: CARD_MAP_HEIGHT }}>
        <FarmMap
          variant="outline"
          interactive={false}
          showLabels={false}
          farmTag={farm.name}
          parcels={farm.parcels.map((f) => ({
            id: f.id,
            name: f.name,
            crop: f.crop,
            cropLabel: "",
            boundary: f.boundary,
            status: f.status.today,
          }))}
        />
      </View>
      <View style={{ padding: space.md, gap: space.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <AppText variant="section" numberOfLines={1}>
              {farm.name}
            </AppText>
            <AppText variant="secondary">
              {t("moderator.farmLine", { count: farm.parcels.length })} · {t("common.area", areaLabelValues(farm.areaHa))}
            </AppText>
          </View>
          <Icon name="forward" size={20} color={colors.textSecondary} />
        </View>
        <PartsBar bar={bar ? bar(farm) : conditionBar(farm, t)} />
      </View>
    </Pressable>
  );
}

/** How much of the farm's area is in each condition this week. */
function conditionBar(farm: Farm, t: TFunction): Bar {
  const parts = areaByState(farm.parcels, "today").map((p) => ({
    key: p.state,
    color: STATUS[p.color].solid,
    value: p.areaHa,
    text: t("farms.feddanOf", { n: feddan(p.areaHa), status: t(`state.${p.state}`) }),
  }));
  return { caption: t("farms.thisWeek"), parts };
}

/** One bar split into coloured parts, then the parts in words. */
function PartsBar({ bar: { caption, parts } }: { bar: Bar }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="caption">{caption}</AppText>
      <View
        accessible
        accessibilityLabel={parts.map((p) => p.text).join(", ")}
        style={{ flexDirection: "row", height: 14, borderRadius: 7, overflow: "hidden", backgroundColor: colors.placeholder }}
      >
        {parts.map((p) => (
          <View key={p.key} style={{ flex: p.value / total, backgroundColor: p.color }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.md, rowGap: 2 }}>
        {parts.map((p) => (
          <View key={p.key} style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color }} />
            <AppText variant="caption" style={{ fontFamily: fonts.semibold, color: colors.text }}>
              {p.text}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}
