// A small picture of a parcel (or a whole farm): its real shape, filled with its status colour,
// with the crop's icon in the corner. Drawn on the phone from the boundary, so it needs no
// internet image service and always matches the map.
import { View } from "react-native";
import Svg, { Polygon } from "react-native-svg";

import { STATUS, type Status } from "@/constants/labels";
import { colors } from "@/constants/theme";
import type { Crop } from "@/features/fields/types";
import type { LatLng } from "@/lib/geo";
import { CropIcon } from "./CropIcon";

type Shape = { boundary: LatLng[]; status: Status };

/** Turns lat/lng rings into SVG points that fit a box, keeping the real proportions. */
function project(shapes: LatLng[][], box: number, pad: number) {
  const all = shapes.flat();
  if (all.length === 0) return shapes.map(() => "");
  const lats = all.map((p) => p.latitude);
  const lngs = all.map((p) => p.longitude);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180); // shrink longitude so shapes aren't stretched
  const spanX = Math.max((east - west) * k, 1e-9);
  const spanY = Math.max(north - south, 1e-9);
  const scale = (box - pad * 2) / Math.max(spanX, spanY);
  const offX = (box - spanX * scale) / 2;
  const offY = (box - spanY * scale) / 2;
  return shapes.map((ring) =>
    ring.map((p) => `${(offX + (p.longitude - west) * k * scale).toFixed(1)},${(offY + (north - p.latitude) * scale).toFixed(1)}`).join(" "),
  );
}

type Props = {
  shapes: Shape[]; // one shape for a parcel, several for a farm
  crop?: Crop; // shows the crop badge (leave out for a farm with mixed crops)
  size?: number;
};

export function ParcelPicture({ shapes, crop, size = 64 }: Props) {
  const points = project(
    shapes.map((s) => s.boundary),
    size,
    size * 0.1,
  );
  const badge = Math.round(size * 0.42);
  return (
    <View
      accessible={false}
      style={{ width: size, height: size, borderRadius: 12, backgroundColor: colors.pictureBg, overflow: "visible" }}
    >
      <Svg width={size} height={size}>
        {shapes.map((s, i) => {
          const st = STATUS[s.status];
          return (
            <Polygon
              key={i}
              points={points[i]}
              fill={st.solid}
              fillOpacity={s.status === "noData" ? 0.25 : 0.7}
              stroke={st.border}
              strokeWidth={1.5}
              strokeDasharray={st.dashed ? "3,2" : undefined}
              strokeLinejoin="round"
            />
          );
        })}
      </Svg>
      {crop ? (
        <View
          style={{
            position: "absolute",
            end: -6,
            bottom: -6,
            width: badge,
            height: badge,
            borderRadius: badge / 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <CropIcon crop={crop} size={Math.round(badge * 0.66)} />
        </View>
      ) : null}
    </View>
  );
}
