// Web stand-in for the farm map (react-native-maps is phone-only): the same parcels, colours and
// tags drawn on a plain earth-coloured background, so the screen can be previewed in a browser.
import { useState } from "react";
import { Pressable, View } from "react-native";

import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import type { LatLng } from "@/lib/geo";
import { centerOf, middleOf, OUTLINE_FILL, paintOf, type FarmMapProps } from "./farmMapShared";
import { labelLayout } from "./labelLayout";
import { CountBadge, FarmTag, ParcelLabel } from "./ParcelLabel";

export function FarmMap({ parcels, onPressParcel, showLabels = true, variant = "status", farmTag, marks = [] }: FarmMapProps) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const outline = variant === "outline";
  const pad = 28;
  const pts = parcels.flatMap((p) => p.boundary);
  const lats = pts.map((p) => p.latitude);
  const lngs = pts.map((p) => p.longitude);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const spanX = Math.max((Math.max(...lngs) - west) * k, 1e-9);
  const spanY = Math.max(north - south, 1e-9);
  const scale = Math.min(Math.max(size.w - pad * 2, 1) / spanX, Math.max(size.h - pad * 2, 1) / spanY);
  const left = (size.w - spanX * scale) / 2;
  const top = (size.h - spanY * scale) / 2;
  const xy = (p: LatLng) => ({ x: left + (p.longitude - west) * k * scale, y: top + (north - p.latitude) * scale });
  const toPoints = (ring: LatLng[]) =>
    ring
      .map(xy)
      .map(({ x, y }) => `${x},${y}`)
      .join(" ");
  const labels = showLabels && !outline && size.w > 0 ? labelLayout(parcels, xy) : {};

  return (
    <View
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: mapStyle.ground }}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {size.w > 0 && pts.length > 0 ? (
        <>
          <svg width={size.w} height={size.h} style={{ position: "absolute", top: 0, left: 0 }}>
            {outline ? null : parcels.map((p) => <polygon key={`edge-${p.id}`} points={toPoints(p.boundary)} fill="none" stroke={mapStyle.outerOutline} strokeWidth={5} />)}
            {parcels.map((p) => {
              const paint = paintOf(p, STATUS[p.status].solid, STATUS[p.status].border, mapStyle.fillOpacity, mapStyle.noDataFillOpacity);
              const canTap = !outline && !!onPressParcel && p.tappable !== false;
              return (
                <polygon
                  key={p.id}
                  points={toPoints(p.boundary)}
                  fill={outline ? OUTLINE_FILL : paint.solid}
                  fillOpacity={outline ? 1 : paint.opacity}
                  stroke={outline ? "none" : mapStyle.line}
                  strokeWidth={outline ? 0 : 2.5}
                  onClick={canTap ? () => onPressParcel?.(p.id) : undefined}
                  style={{ cursor: canTap ? "pointer" : undefined }}
                />
              );
            })}
            {marks.map((m) => (
              <polygon key={`mark-${m.key}`} data-testid={`square-${m.key}`} points={toPoints(m.corners)} fill={m.color} stroke={mapStyle.line} strokeWidth={2} pointerEvents="none" />
            ))}
          </svg>
          {showLabels && !outline
            ? parcels.map((p) => {
                const label = labels[p.id];
                if (!label) return null;
                return (
                  <Pressable
                    key={`label-${p.id}`}
                    onPress={() => (p.tappable !== false ? onPressParcel?.(p.id) : undefined)}
                    style={{ position: "absolute", left: label.x, top: label.y, transform: [{ translateX: "-50%" }, { translateY: "-50%" }] }}
                  >
                    <ParcelLabel parcel={p} mode={label.mode} size={label.size} />
                  </Pressable>
                );
              })
            : null}
          {parcels.map((p) =>
            p.badge ? (
              <View
                key={`badge-${p.id}`}
                pointerEvents="none"
                style={{ position: "absolute", left: xy(centerOf(p.boundary)).x, top: xy(centerOf(p.boundary)).y, transform: [{ translateX: "-50%" }, { translateY: "-50%" }] }}
              >
                <CountBadge count={p.badge} />
              </View>
            ) : null,
          )}
          {farmTag ? (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: xy(middleOf(pts)).x,
                top: xy(middleOf(pts)).y,
                transform: [{ translateX: "-50%" }, { translateY: "-50%" }],
              }}
            >
              <FarmTag name={farmTag} />
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
