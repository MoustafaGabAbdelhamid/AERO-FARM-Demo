// Satellite map of one field, with every 10 m square coloured by its status.
// The map stays on the field: dragging or zooming away slides it back.
import { useRef, useState } from "react";
import { StyleSheet } from "react-native";
import MapView, { Overlay, Polygon, type MapPressEvent } from "react-native-maps";

import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import { nearestSquare, type LatLng } from "@/lib/geo";
import { keepInside, startRegion } from "@/lib/mapBounds";
import { newTapFilter } from "@/lib/mapTaps";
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

export function FieldMap({ field, squares, selected, onSelect, bottomInset, frameOn, marks = [], showMe = false }: Props) {
  const mapRef = useRef<MapView>(null);
  const picture = useFarmPicture(field.farmId); // without internet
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
      mapType={picture ? "none" : "satellite"}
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
      {picture ? <Overlay image={{ uri: picture.uri }} bounds={[[picture.north, picture.west], [picture.south, picture.east]]} /> : null}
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

      {marks.map((m) => (
        <Polygon key={`mark-${m.key}-${m.color}`} coordinates={m.corners} fillColor={withAlpha(m.color, 0.8)} strokeColor={mapStyle.line} strokeWidth={3} zIndex={9} />
      ))}

      {selected ? (
        <>
          <Polygon coordinates={selected.corners} fillColor="transparent" strokeColor={mapStyle.outerOutline} strokeWidth={8} zIndex={10} />
          <Polygon coordinates={selected.corners} fillColor="transparent" strokeColor={mapStyle.line} strokeWidth={4} zIndex={11} />
        </>
      ) : null}
    </MapView>
  );
}
