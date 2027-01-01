// The browser's map of one field: satellite pictures, and every 10 m square coloured by its status.
import { useMemo } from "react";

import { TileMap } from "@/components/TileMap";
import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import type { LatLng } from "@/lib/geo";
import { useFarmPicture } from "../useFarmPicture";
import type { Field, FieldSquare, MapMark } from "../types";

type Props = {
  field: Field;
  squares: FieldSquare[];
  selected: FieldSquare | null;
  onSelect: (square: FieldSquare | null) => void;
  bottomInset: number;
  endInset?: number; // covered by a panel at the side
  frameOn?: LatLng[]; // points to zoom to (default: the whole field)
  marks?: MapMark[]; // squares that stand out: chosen ones, or where the inspector must go
  showMe?: boolean; // only on phones
};

export function FieldMap({ field, squares, selected, onSelect, bottomInset, endInset = 0, frameOn, marks = [] }: Props) {
  const points = useMemo(() => (frameOn && frameOn.length > 0 ? frameOn : field.boundary), [frameOn, field.boundary]);
  const picture = useFarmPicture(field.farmId);
  return (
    <TileMap picture={picture} points={points} bottomInset={bottomInset} endInset={endInset}>
      {(at, size) => {
        const toPoints = (ring: LatLng[]) =>
          ring
            .map(at)
            .map(({ x, y }) => `${x},${y}`)
            .join(" ");
        return (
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
            <polygon points={toPoints(field.boundary)} fill="none" stroke={mapStyle.outerOutline} strokeWidth={5} pointerEvents="none" />
            <polygon points={toPoints(field.boundary)} fill="none" stroke={mapStyle.line} strokeWidth={2.5} pointerEvents="none" />
            {marks.map((m) =>
              m.ring ? (
                <g key={`mark-${m.key}`} data-testid={`ring-${m.key}`} fill="none" pointerEvents="none">
                  <polygon points={toPoints(m.corners)} stroke={mapStyle.tagSolid} strokeWidth={7} />
                  <polygon points={toPoints(m.corners)} stroke={mapStyle.line} strokeWidth={3.5} />
                </g>
              ) : (
                <polygon key={`mark-${m.key}`} points={toPoints(m.corners)} fill={m.color} fillOpacity={0.8} stroke={mapStyle.line} strokeWidth={3} pointerEvents="none" />
              ),
            )}
            {selected ? (
              <>
                <polygon points={toPoints(selected.corners)} fill="none" stroke={mapStyle.tagSolid} strokeWidth={7} pointerEvents="none" />
                <polygon points={toPoints(selected.corners)} fill="none" stroke={mapStyle.line} strokeWidth={3.5} pointerEvents="none" />
              </>
            ) : null}
          </svg>
        );
      }}
    </TileMap>
  );
}
