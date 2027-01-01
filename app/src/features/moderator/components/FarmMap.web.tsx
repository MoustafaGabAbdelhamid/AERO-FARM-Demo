// The browser's map of a farm: satellite pictures, and its parcels in their colours with their names.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";

import { TileMap } from "@/components/TileMap";
import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import { useFarmPicture } from "@/features/fields/useFarmPicture";
import type { LatLng } from "@/lib/geo";
import { paintOf, type FarmMapProps } from "./farmMapShared";
import { labelLayout, seenOf } from "./labelLayout";
import { ParcelLabel } from "./ParcelLabel";

export function FarmMap({ parcels, onPressParcel, showLabels = true, bottomInset = 0, endInset = 0, marks = [], squares = [], selected, farmId }: FarmMapProps) {
  // The frame follows the borders, not every new list with the same parcels in it.
  const borders = JSON.stringify(parcels.map((p) => p.boundary));
  const points = useMemo(() => (JSON.parse(borders) as LatLng[][]).flat(), [borders]);
  const picture = useFarmPicture(farmId);
  const rtl = useTranslation().i18n.language === "ar";
  return (
    <TileMap picture={picture} points={points} bottomInset={bottomInset} endInset={endInset}>
      {(at, size) => {
        const toPoints = (ring: LatLng[]) =>
          ring
            .map(at)
            .map(({ x, y }) => `${x},${y}`)
            .join(" ");
        const labels = showLabels ? labelLayout(parcels, at, seenOf(size.w, size.h, bottomInset, endInset, rtl)) : {};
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
                    fillOpacity={squares.length ? 0 : paint.opacity} // the squares carry the colour
                    stroke={mapStyle.line}
                    strokeWidth={p.id === selected || p.strong ? 5 : 2.5}
                    onClick={canTap ? () => onPressParcel?.(p.id) : undefined}
                    style={{ cursor: canTap ? "pointer" : undefined }}
                  />
                );
              })}
              {/* One path for each state: far quicker to draw than hundreds of squares. */}
              {[...new Set(squares.map((s) => s.status))].map((status) => (
                <path key={status} d={squares.filter((s) => s.status === status).map((s) => `M${toPoints(s.corners)}Z`).join("")} fill={STATUS[status].solid} fillOpacity={status === "noData" ? mapStyle.noDataFillOpacity : mapStyle.fillOpacity} stroke={mapStyle.gridLine} strokeWidth={0.6} pointerEvents="none" />
              ))}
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
                  <ParcelLabel parcel={label.short ? { ...p, sub: undefined } : p} />
                </Pressable>
              );
            })}
          </>
        );
      }}
    </TileMap>
  );
}
