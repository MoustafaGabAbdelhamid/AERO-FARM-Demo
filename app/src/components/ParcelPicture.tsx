// A small picture of a parcel, drawn from its own 10 x 10 m squares, so people see where the problem
// is before they open it. Until the squares are there (or when they can't load) it is the parcel's
// shape in the colour of its state. It needs no picture from the internet.
import { memo, useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Polygon } from "react-native-svg";

import { STATUS, type Status } from "@/constants/labels";

import { useFieldSquares } from "@/features/fields/hooks";
import type { Field, FieldSquare, Period } from "@/features/fields/types";
import type { LatLng } from "@/lib/geo";
import { useColors } from "@/lib/settings";

/** In a longer list each parcel shows its shape: its squares are asked for one parcel at a time. */
export const MOST_WITH_SQUARES = 12;

/** The corners as points in a box, with the real proportions. */
function shapeIn(ring: LatLng[], box: number): string {
  if (ring.length === 0) return "";
  const lats = ring.map((p) => p.latitude);
  const lngs = ring.map((p) => p.longitude);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const k = Math.cos((north * Math.PI) / 180); // a degree of longitude is shorter
  const width = (Math.max(...lngs) - west) * k;
  const height = north - Math.min(...lats);
  const scale = box / Math.max(width, height, 1e-9);
  return ring
    .map((p) => `${((box - width * scale) / 2 + (p.longitude - west) * k * scale).toFixed(1)},${((box - height * scale) / 2 + (north - p.latitude) * scale).toFixed(1)}`)
    .join(" ");
}

/** One path for each colour. One square is one unit wide; x goes to the east and y to the north. */
function squaresByColour(squares: FieldSquare[], period: Period) {
  const west = Math.min(...squares.map((s) => s.x));
  const north = Math.max(...squares.map((s) => s.y));
  const paths = new Map<Status, string>();
  let width = 0;
  let height = 0;
  for (const s of squares) {
    const x = (s.x - west) / 10;
    const y = (north - s.y) / 10;
    width = Math.max(width, x + 1);
    height = Math.max(height, y + 1);
    const status = s.byPeriod[period];
    paths.set(status, `${paths.get(status) ?? ""}M${x} ${y}h.87v.87h-.87z`);
  }
  const size = Math.max(width, height);
  return { paths: [...paths], box: `${(width - size) / 2} ${(height - size) / 2} ${size} ${size}` };
}

type Props = { field: Field; period?: Period; size?: number; withSquares?: boolean; plain?: boolean }; // plain: only its shape, for the admin

export const ParcelPicture = memo(function ParcelPicture({ field, period = "today", size = 60, withSquares = true, plain = false }: Props) {
  const colors = useColors();
  const { data: squares } = useFieldSquares(field.id, undefined, withSquares && !plain && field.status.today !== "noData");
  const picture = useMemo(() => (squares?.length ? squaresByColour(squares, period) : null), [squares, period]);
  const inner = Math.round(size * 0.8);
  const state = STATUS[field.status[period]];
  return (
    // The state is written beside it, so a screen reader skips the picture.
    <View
      testID={`picture-${field.id}`}
      aria-hidden
      style={{ width: size, height: size, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.pictureBg }}
    >
      {picture ? (
        <Svg width={inner} height={inner} viewBox={picture.box}>
          {picture.paths.map(([status, d]) => (
            <Path key={status} d={d} fill={STATUS[status].solid} />
          ))}
        </Svg>
      ) : (
        <Svg width={inner} height={inner}>
          <Polygon points={shapeIn(field.boundary, inner)} fill={plain ? colors.textSecondary : state.solid} />
        </Svg>
      )}
    </View>
  );
});
