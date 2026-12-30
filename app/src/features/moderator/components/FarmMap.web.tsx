// The browser's map of a farm: satellite pictures, and its parcels in their colours with their names.
import { useMemo } from "react";
import { Pressable, View } from "react-native";

import { TileMap } from "@/components/TileMap";
import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import { useFarmPicture } from "@/features/fields/useFarmPicture";
import type { LatLng } from "@/lib/geo";
import { centerOf, paintOf, type FarmMapProps } from "./farmMapShared";
import { labelLayout } from "./labelLayout";
import { CountBadge, ParcelLabel } from "./ParcelLabel";

export function FarmMap({ parcels, onPressParcel, showLabels = true, bottomInset = 0, endInset = 0, marks = [], selected, farmId }: FarmMapProps) {
  // The frame follows the borders, not every new list with the same parcels in it.
  const borders = JSON.stringify(parcels.map((p) => p.boundary));
  const points = useMemo(() => (JSON.parse(borders) as LatLng[][]).flat(), [borders]);
  const picture = useFarmPicture(farmId);
  return (
    <TileMap picture={picture} points={points} bottomInset={bottomInset} endInset={endInset}>
      {(at, size) => {
        const toPoints = (ring: LatLng[]) =>
          ring
            .map(at)
            .map(({ x, y }) => `${x},${y}`)
            .join(" ");
        const labels = showLabels ? labelLayout(parcels, at) : {};
        return (
          <>
            <svg width={size.w} height={size.h} style={{ position: "absolute", top: 0, left: 0 }}>
              {parcels.map((p) => (
                <polygon key={`edge-${p.id}`} points={toPoints(p.boundary)} fill="none" stroke={mapStyle.outerOutline} strokeWidth={p.id === selected ? 9 : 5} />
              ))}
              {parcels.map((p) => {
                const paint = paintOf(p, STATUS[p.status].solid, STATUS[p.status].border, mapStyle.fillOpacity, mapStyle.noDataFillOpacity);
                const canTap = !!onPressParcel && p.tappable !== false;
                return (
                  <polygon
                    key={p.id}
                    data-testid={`shape-${p.id}`}
                    points={toPoints(p.boundary)}
                    fill={paint.solid}
                    fillOpacity={paint.opacity}
                    stroke={mapStyle.line}
                    strokeWidth={p.id === selected ? 5 : 2.5}
                    onClick={canTap ? () => onPressParcel?.(p.id) : undefined}
                    style={{ cursor: canTap ? "pointer" : undefined }}
                  />
                );
              })}
              {marks.map((m) => (
                <polygon key={`mark-${m.key}`} data-testid={`square-${m.key}`} points={toPoints(m.corners)} fill={m.color} stroke={mapStyle.line} strokeWidth={2} pointerEvents="none" />
              ))}
            </svg>
            {parcels.map((p) => {
              const label = labels[p.id];
              if (!label) return null;
              return (
                <Pressable
                  key={`label-${p.id}`}
                  disabled={!onPressParcel || p.tappable === false}
                  onPress={() => onPressParcel?.(p.id)}
                  style={{ position: "absolute", left: label.x, top: label.y, transform: [{ translateX: "-50%" }, { translateY: "-50%" }] }}
                >
                  <ParcelLabel parcel={p} mode={label.mode} size={label.size} />
                </Pressable>
              );
            })}
            {parcels.map((p) =>
              p.badge ? (
                <View
                  key={`badge-${p.id}`}
                  pointerEvents="none"
                  style={{ position: "absolute", left: at(centerOf(p.boundary)).x, top: at(centerOf(p.boundary)).y, transform: [{ translateX: "-50%" }, { translateY: "-50%" }] }}
                >
                  <CountBadge count={p.badge} />
                </View>
              ) : null,
            )}
          </>
        );
      }}
    </TileMap>
  );
}
