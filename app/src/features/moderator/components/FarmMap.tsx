// Satellite map of a farm: every parcel filled with its status colour, with its name at its top edge
// (hidden while the parcel is small on the screen). Tap a parcel to open it.
// The map stays on the farm: dragging or zooming away slides it back.
import { Fragment, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Path } from "react-native-svg";
import MapView, { Marker, Polygon, type Region } from "react-native-maps";

import { OwnMap } from "@/components/OwnMap";
import { STATUS } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import { useFarmPicture } from "@/features/fields/useFarmPicture";
import { pointInPolygon, type LatLng } from "@/lib/geo";
import { keepInside, startRegion } from "@/lib/mapBounds";
import { useOwnMap } from "@/lib/ownMap";
import type { ToScreen } from "@/lib/tiles";
import { paintOf, type FarmMapProps } from "./farmMapShared";
import { labelLayout, seenOf } from "./labelLayout";
import { ParcelLabel } from "./ParcelLabel";

const withAlpha = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

export function FarmMap(props: FarmMapProps) {
  return useOwnMap() ? <OwnFarmMap {...props} /> : <GoogleOrAppleMap {...props} />;
}

function OwnFarmMap({ parcels, onPressParcel, showLabels = true, bottomInset = 0, marks = [], showMe = false, farmId }: FarmMapProps) {
  const picture = useFarmPicture(farmId);
  const borders = JSON.stringify(parcels.map((p) => p.boundary));
  const points = useMemo(() => (JSON.parse(borders) as LatLng[][]).flat(), [borders]);
  const line = (ring: LatLng[], at: ToScreen) =>
    `M${ring
      .map(at)
      .map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join("L")}Z`;
  return (
    <OwnMap
      points={points}
      bottomInset={bottomInset}
      picture={picture}
      showMe={showMe}
      onTap={(p) => {
        const hit = parcels.find((x) => x.tappable !== false && pointInPolygon(p, x.boundary));
        if (hit) onPressParcel?.(hit.id);
      }}
      shapes={(at) => (
        <>
          {parcels.map((p) => {
            const paint = paintOf(p, STATUS[p.status].solid, STATUS[p.status].border, mapStyle.fillOpacity, mapStyle.noDataFillOpacity);
            return <Path key={p.id} d={line(p.boundary, at)} fill={paint.solid} fillOpacity={paint.opacity} stroke={mapStyle.line} strokeWidth={p.strong ? 4 : 2.5} />;
          })}
          {marks.map((m) => (
            <Path key={m.key} d={line(m.corners, at)} fill={m.color} stroke={mapStyle.line} strokeWidth={2} />
          ))}
        </>
      )}
      labels={(at, seen) => {
        const places = showLabels ? labelLayout(parcels, at, seen) : {};
        return parcels.map((p) => {
          const label = places[p.id];
          return label ? (
            <View key={p.id} style={{ position: "absolute", left: label.x, top: label.y, transform: [{ translateX: "-50%" }, { translateY: "-50%" }], pointerEvents: "none" }}>
              <ParcelLabel parcel={label.short ? { ...p, sub: undefined } : p} />
            </View>
          ) : null;
        });
      }}
    />
  );
}

function GoogleOrAppleMap({ parcels, onPressParcel, showLabels = true, bottomInset = 0, marks = [], showMe = false }: FarmMapProps) {
  const mapRef = useRef<MapView>(null);
  const { i18n } = useTranslation(); // a marker is drawn once: a new key draws its name in the new language
  const all = useMemo(() => parcels.flatMap((p) => p.boundary), [parcels]);
  const [view, setView] = useState<{ region: Region; w: number; h: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  // Where each tag goes for the current zoom.
  const labels = useMemo(() => {
    if (!view || !showLabels) return {};
    const { region, w, h } = view;
    if (!w || !h) return {};
    const west = region.longitude - region.longitudeDelta / 2;
    const north = region.latitude + region.latitudeDelta / 2;
    const toScreen = (p: LatLng) => ({
      x: ((p.longitude - west) / region.longitudeDelta) * w,
      y: ((north - p.latitude) / region.latitudeDelta) * h,
    });
    const layout = labelLayout(parcels, toScreen, seenOf(w, h, bottomInset));
    return Object.fromEntries(
      Object.entries(layout).flatMap(([id, l]) =>
        l
          ? [[id, { ...l, at: { longitude: west + (l.x / w) * region.longitudeDelta, latitude: north - (l.y / h) * region.latitudeDelta } }]]
          : [],
      ),
    );
  }, [view, parcels, showLabels, bottomInset]);

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapType="satellite"
      initialRegion={startRegion(all)}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onMapReady={() =>
        mapRef.current?.fitToCoordinates(all, { edgePadding: { top: 48, right: 32, bottom: bottomInset + 32, left: 32 }, animated: false })
      }
      onRegionChangeComplete={(region) => {
        setView({ region, ...size });
        keepInside(mapRef.current, region, all, size.h > 0 ? bottomInset / size.h : 0);
      }}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      showsUserLocation={showMe}
    >
      {parcels.map((p) => {
        const paint = paintOf(p, STATUS[p.status].solid, STATUS[p.status].border, mapStyle.fillOpacity, mapStyle.noDataFillOpacity);
        const canTap = !!onPressParcel && p.tappable !== false;
        return (
          <Fragment key={p.id}>
            {/* A dark line under the white one, so the border shows on light and on dark land. */}
            <Polygon coordinates={p.boundary} fillColor="transparent" strokeColor={mapStyle.outerOutline} strokeWidth={5} zIndex={1} />
            <Polygon
              coordinates={p.boundary}
              fillColor={withAlpha(paint.solid, paint.opacity)}
              strokeColor={mapStyle.line}
              strokeWidth={p.strong ? 4 : 2.5}
              tappable={canTap}
              onPress={() => (canTap ? onPressParcel?.(p.id) : undefined)}
              zIndex={2}
            />
          </Fragment>
        );
      })}
      {marks.map((m) => (
        <Polygon key={`mark-${m.key}-${m.color}`} coordinates={m.corners} fillColor={m.color} strokeColor={mapStyle.line} strokeWidth={2} zIndex={5} />
      ))}
      {showLabels && view
        ? parcels.map((p) => {
            const label = labels[p.id];
            if (!label) return null;
            return (
              <Marker
                key={`label-${p.id}-${p.status}-${p.chosen}-${p.sub}-${label.short}-${i18n.language}`}
                coordinate={label.at}
                tracksViewChanges={false}
                anchor={{ x: 0.5, y: 0.5 }}
                onPress={() => (p.tappable !== false ? onPressParcel?.(p.id) : undefined)}
              >
                <ParcelLabel parcel={label.short ? { ...p, sub: undefined } : p} />
              </Marker>
            );
          })
        : null}
    </MapView>
  );
}
