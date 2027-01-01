// Satellite map of one field, with every 10 m square coloured by its status.
// The map stays on the field: dragging or zooming away slides it back.
import { Fragment, useMemo, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { Path } from "react-native-svg";
import MapView, { Polygon, type MapPressEvent } from "react-native-maps";

import { OwnMap } from "@/components/OwnMap";
import { STATUS, type Status } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import { nearestSquare, type LatLng } from "@/lib/geo";
import { keepInside, startRegion } from "@/lib/mapBounds";
import { newTapFilter } from "@/lib/mapTaps";
import { useOwnMap } from "@/lib/ownMap";
import type { ToScreen } from "@/lib/tiles";
import { useFarmPicture } from "../useFarmPicture";
import type { Field, FieldSquare, MapMark } from "../types";

type Props = {
  field: Field;
  squares: FieldSquare[]; // the field's satellite squares, each with today's status
  selected: FieldSquare | null;
  onSelect: (square: FieldSquare | null) => void;
  bottomInset: number; // space covered by the details panel, so the field is framed above it
  endInset?: number; // only in the browser
  frameOn?: LatLng[]; // points to zoom to (default: the whole field)
  marks?: MapMark[]; // squares that stand out: chosen ones, or where the inspector must go
  showMe?: boolean; // the person's own position as a dot
};

const withAlpha = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

export function FieldMap(props: Props) {
  return useOwnMap() ? <OwnFieldMap {...props} /> : <GoogleOrAppleMap {...props} />;
}

const line = (ring: LatLng[], at: ToScreen) =>
  `M${ring
    .map(at)
    .map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join("L")}Z`;

function OwnFieldMap({ field, squares, selected, onSelect, bottomInset, frameOn, marks = [], showMe }: Props) {
  const picture = useFarmPicture(field.farmId);
  const points = useMemo(() => (frameOn && frameOn.length > 0 ? frameOn : field.boundary), [frameOn, field.boundary]);
  // One path for each colour: far quicker to draw than hundreds of squares.
  const byStatus = useMemo(() => {
    const out = new Map<Status, FieldSquare[]>();
    for (const s of squares) out.set(s.status, [...(out.get(s.status) ?? []), s]);
    return [...out];
  }, [squares]);
  return (
    <OwnMap
      points={points}
      bottomInset={bottomInset}
      picture={picture}
      showMe={showMe}
      onTap={(p) => onSelect(nearestSquare(squares, p) ?? null)}
      shapes={(at) => (
        <>
          {byStatus.map(([status, list]) => (
            <Path key={status} d={list.map((s) => line(s.corners, at)).join("")} fill={STATUS[status].solid} fillOpacity={status === "noData" ? mapStyle.noDataFillOpacity : mapStyle.fillOpacity} stroke={mapStyle.gridLine} strokeWidth={0.6} />
          ))}
          <Path d={line(field.boundary, at)} fill="none" stroke={mapStyle.outerOutline} strokeWidth={5} />
          <Path d={line(field.boundary, at)} fill="none" stroke={mapStyle.line} strokeWidth={2.5} />
          {marks.map((m) =>
            m.ring ? (
              <Fragment key={m.key}>
                <Path d={line(m.corners, at)} fill="none" stroke={mapStyle.tagSolid} strokeWidth={7} />
                <Path d={line(m.corners, at)} fill="none" stroke={mapStyle.line} strokeWidth={3.5} />
              </Fragment>
            ) : (
              <Path key={m.key} d={line(m.corners, at)} fill={m.color} fillOpacity={0.8} stroke={mapStyle.line} strokeWidth={3} />
            ),
          )}
          {selected ? <Path d={line(selected.corners, at)} fill="none" stroke={mapStyle.line} strokeWidth={4} /> : null}
        </>
      )}
    />
  );
}

function GoogleOrAppleMap({ field, squares, selected, onSelect, bottomInset, frameOn, marks = [], showMe = false }: Props) {
  const mapRef = useRef<MapView>(null);
  const [isNewTap] = useState(newTapFilter);
  const [height, setHeight] = useState(0);

  const frameField = () =>
    mapRef.current?.fitToCoordinates(frameOn && frameOn.length > 0 ? frameOn : field.boundary, {
      edgePadding: { top: 48, right: 32, bottom: bottomInset + 32, left: 32 },
      animated: false,
    });

  // Tap anywhere: pick the square under the finger (or the nearest one, since fingers are wide).
  const handlePress = (e: MapPressEvent) => {
    if (!isNewTap(e.nativeEvent.coordinate)) return; // the same finger tap, reported again
    onSelect(nearestSquare(squares, e.nativeEvent.coordinate) ?? null);
  };

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapType="satellite"
      initialRegion={startRegion(field.boundary)}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      onMapReady={frameField}
      onPress={handlePress}
      onRegionChangeComplete={(region) => keepInside(mapRef.current, region, field.boundary, height > 0 ? bottomInset / height : 0)}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      showsUserLocation={showMe}
    >
      {squares.map((sq) => {
        const alpha = sq.status === "noData" ? mapStyle.noDataFillOpacity : mapStyle.fillOpacity;
        return (
          <Polygon
            key={sq.key}
            coordinates={sq.corners}
            fillColor={withAlpha(STATUS[sq.status].solid, alpha)}
            strokeColor={mapStyle.innerOutline}
            strokeWidth={0.5}
            zIndex={1}
          />
        );
      })}

      {/* Field boundary: dark line under a white line, visible on light and dark ground.
          zIndex sets the drawing order on Android: squares 1, boundary 2-3, selected square 10. */}
      <Polygon
        coordinates={field.boundary}
        fillColor="transparent"
        strokeColor={mapStyle.outerOutline}
        strokeWidth={5}
        zIndex={2}
      />
      <Polygon coordinates={field.boundary} fillColor="transparent" strokeColor={mapStyle.line} strokeWidth={2.5} zIndex={3} />

      {marks.map((m) =>
        m.ring ? (
          <Fragment key={`mark-${m.key}`}>
            <Polygon coordinates={m.corners} fillColor="transparent" strokeColor={mapStyle.tagSolid} strokeWidth={7} zIndex={9} />
            <Polygon coordinates={m.corners} fillColor="transparent" strokeColor={mapStyle.line} strokeWidth={3.5} zIndex={10} />
          </Fragment>
        ) : (
          <Polygon key={`mark-${m.key}-${m.color}`} coordinates={m.corners} fillColor={withAlpha(m.color, 0.8)} strokeColor={mapStyle.line} strokeWidth={3} zIndex={9} />
        ),
      )}

      {selected ? (
        <>
          <Polygon coordinates={selected.corners} fillColor="transparent" strokeColor={mapStyle.outerOutline} strokeWidth={8} zIndex={10} />
          <Polygon coordinates={selected.corners} fillColor="transparent" strokeColor={mapStyle.line} strokeWidth={4} zIndex={11} />
        </>
      ) : null}
    </MapView>
  );
}
