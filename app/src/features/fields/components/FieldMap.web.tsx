// Web stand-in for the satellite map (react-native-maps is phone-only).
// Draws the same coloured 10 m squares on a plain earth-coloured background, so the
// field screen can be previewed and screenshotted in a browser. Not used on phones.
import { useState } from "react";
import { View } from "react-native";

import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import type { LatLng } from "@/lib/geo";
import type { Field, FieldSquare, MapMark } from "../types";

type Props = {
  field: Field;
  squares: FieldSquare[];
  selected: FieldSquare | null;
  onSelect: (square: FieldSquare | null) => void;
  bottomInset: number;
  frameOn?: LatLng[]; // points to zoom to (default: the whole field)
  marks?: MapMark[]; // squares that stand out: chosen ones, or where the inspector must go
  showMe?: boolean;
};

// frameOn and showMe are ignored here: the stand-in always shows the whole field.
export function FieldMap({ field, squares, selected, onSelect, bottomInset, marks = [] }: Props) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const pad = 24;

  // Fit the field into the space above the panel. Longitude is shrunk by cos(latitude)
  // so the squares look square on screen.
  const pts = [...field.boundary, ...squares.flatMap((s) => s.corners)];
  const lats = pts.map((p) => p.latitude);
  const lngs = pts.map((p) => p.longitude);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const spanX = Math.max((east - west) * k, 1e-9);
  const spanY = Math.max(north - south, 1e-9);
  const availW = Math.max(size.w - pad * 2, 1);
  const availH = Math.max(size.h - bottomInset - pad * 2, 1);
  const scale = Math.min(availW / spanX, availH / spanY);
  const left = (size.w - spanX * scale) / 2;
  const top = pad + (availH - spanY * scale) / 2;
  const toPoints = (ring: LatLng[]) =>
    ring.map((p) => `${left + (p.longitude - west) * k * scale},${top + (north - p.latitude) * scale}`).join(" ");

  return (
    <View
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: mapStyle.ground }}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {size.w > 0 && pts.length > 0 ? (
        <svg width={size.w} height={size.h} style={{ position: "absolute", top: 0, left: 0 }}>
          {squares.map((sq) => (
            <polygon
              key={sq.key}
              points={toPoints(sq.corners)}
              fill={STATUS[sq.status].solid}
              fillOpacity={sq.status === "noData" ? mapStyle.noDataFillOpacity : mapStyle.fillOpacity}
              stroke={mapStyle.gridLine}
              strokeWidth={0.5}
              onClick={() => onSelect(sq)}
              style={{ cursor: "pointer" }}
            />
          ))}
          <polygon points={toPoints(field.boundary)} fill="none" stroke={mapStyle.outerOutline} strokeWidth={5} />
          <polygon points={toPoints(field.boundary)} fill="none" stroke={mapStyle.line} strokeWidth={2.5} />
          {marks.map((m) => (
            <polygon key={`mark-${m.key}`} points={toPoints(m.corners)} fill={m.color} fillOpacity={0.8} stroke={mapStyle.line} strokeWidth={3} pointerEvents="none" />
          ))}
          {selected ? (
            <>
              <polygon points={toPoints(selected.corners)} fill="none" stroke={mapStyle.tagSolid} strokeWidth={7} />
              <polygon points={toPoints(selected.corners)} fill="none" stroke={mapStyle.line} strokeWidth={3.5} />
            </>
          ) : null}
        </svg>
      ) : null}
    </View>
  );
}
