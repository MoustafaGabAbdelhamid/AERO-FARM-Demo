// Our own map for Android phones: satellite pictures (or, without internet, the small farm picture kept on the
// phone) with the parcels on top. Google's map can't start without internet, and needs a key in an installed app.
// It is moved with one finger and made larger or smaller with two. While the fingers move, the drawing only
// slides; it is drawn anew when they let go.
import { Image } from "expo-image";
import * as Location from "expo-location";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Animated, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Circle } from "react-native-svg";

import { fonts, mapStyle } from "@/constants/theme";
import type { LatLng } from "@/lib/geo";
import { areaOf, between, CREDIT, earth, TILE, tilesFor, world, type Look, type Seen, type ToScreen } from "@/lib/tiles";
import { AppText } from "./AppText";

const CLOSEST = 21;
const FARTHEST = 12;
const AROUND = 0.35; // drawn beyond each edge, so that sliding shows no empty stripe

type Picture = { uri: string; south: number; west: number; north: number; east: number };
type Props = {
  points: LatLng[];
  bottomInset?: number;
  picture: Picture | null;
  onTap?: (at: LatLng) => void;
  showMe?: boolean;
  shapes: (at: ToScreen) => ReactNode; // inside one drawing
  labels?: (at: ToScreen, seen: Seen) => ReactNode; // views on top of it
};

export function OwnMap({ points, bottomInset = 0, picture, onTap, showMe = false, shapes, labels }: Props) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [moved, setMoved] = useState<Look | null>(null);
  const [slideX] = useState(() => new Animated.Value(0));
  const [slideY] = useState(() => new Animated.Value(0));
  const [grow] = useState(() => new Animated.Value(1));
  const now = useRef({ x: 0, y: 0, s: 1 });
  const start = useRef({ x: 0, y: 0, s: 1 });
  const me = useMyPlace(showMe);
  const { i18n } = useTranslation(); // the credits are on the side where the page starts to be read

  const area = useMemo(() => areaOf(points), [points]);
  const framed = useMemo<Look>(() => {
    const w = Math.max(size.w - 56, 40);
    const h = Math.max(size.h - bottomInset - 72, 40);
    const zoom = between(Math.log2(Math.min(w / Math.max(area.east - area.west, 1e-9), h / Math.max(area.south - area.north, 1e-9)) / TILE), FARTHEST, CLOSEST);
    return { zoom, middle: { x: (area.west + area.east) / 2, y: (area.north + area.south) / 2 + bottomInset / 2 / (TILE * 2 ** zoom) } };
  }, [area, size, bottomInset]);
  const look = moved ?? framed;
  const scale = TILE * 2 ** look.zoom;

  // The new drawing is there: the slide starts from zero again.
  useLayoutEffect(() => {
    now.current = { x: 0, y: 0, s: 1 };
    slideX.setValue(0);
    slideY.setValue(0);
    grow.setValue(1);
  }, [look, slideX, slideY, grow]);

  const show = (x: number, y: number, s: number) => {
    now.current = { x, y, s };
    slideX.setValue(x);
    slideY.setValue(y);
    grow.setValue(s);
  };
  const letGo = () => {
    const { x, y, s } = now.current;
    if (x === 0 && y === 0 && s === 1) return;
    const zoom = between(look.zoom + Math.log2(s), FARTHEST, CLOSEST);
    const [w, h] = [size.w / (TILE * 2 ** zoom) / 2, size.h / (TILE * 2 ** zoom) / 2];
    // The farm never gets lost: its middle stays within one window of the view.
    setMoved({ zoom, middle: { x: between(look.middle.x - x / s / scale, area.west - w, area.east + w), y: between(look.middle.y - y / s / scale, area.north - h, area.south + h) } });
  };
  // These run when a finger moves, never while drawing.
  /* eslint-disable react-hooks/refs */
  const gesture = Gesture.Race(
    Gesture.Simultaneous(
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(8)
        .onBegin(() => (start.current = now.current))
        .onUpdate((e) => show(start.current.x + e.translationX, start.current.y + e.translationY, now.current.s))
        .onEnd(letGo),
      Gesture.Pinch()
        .runOnJS(true)
        .onUpdate((e) => {
          // What is between the fingers stays between them.
          const s = between(e.scale, 2 ** (FARTHEST - look.zoom), 2 ** (CLOSEST - look.zoom));
          const [fx, fy] = [e.focalX - size.w / 2, e.focalY - size.h / 2];
          const by = s / now.current.s;
          show(fx - (fx - now.current.x) * by, fy - (fy - now.current.y) * by, s);
        })
        .onEnd(letGo),
    ),
    Gesture.Tap()
      .runOnJS(true)
      .maxDistance(10)
      .onEnd((e, ok) => {
        if (ok) onTap?.(earth({ x: look.middle.x + (e.x - size.w / 2) / scale, y: look.middle.y + (e.y - size.h / 2) / scale }));
      }),
  );
  /* eslint-enable react-hooks/refs */

  const canvas = { w: size.w * (1 + 2 * AROUND), h: size.h * (1 + 2 * AROUND) };
  const at: ToScreen = (p) => {
    const q = world(p);
    return { x: canvas.w / 2 + (q.x - look.middle.x) * scale, y: canvas.h / 2 + (q.y - look.middle.y) * scale };
  };
  const [a, b] = picture ? [at({ latitude: picture.north, longitude: picture.west }), at({ latitude: picture.south, longitude: picture.east })] : [null, null];
  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, overflow: "hidden", backgroundColor: mapStyle.ground, direction: "ltr" }}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        {size.w > 0 && points.length > 0 ? (
          <Animated.View style={{ position: "absolute", left: -size.w * AROUND, top: -size.h * AROUND, width: canvas.w, height: canvas.h, transform: [{ translateX: slideX }, { translateY: slideY }, { scale: grow }] }}>
            {a && b ? (
              <Image source={{ uri: picture!.uri }} contentFit="fill" style={{ position: "absolute", left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y }} />
            ) : (
              tilesFor(look, canvas).map((t) => <Image key={t.key} source={{ uri: t.uri }} recyclingKey={t.key} style={{ position: "absolute", left: t.left, top: t.top, width: t.size, height: t.size }} />)
            )}
            <Svg width={canvas.w} height={canvas.h} style={{ position: "absolute" }}>
              {shapes(at)}
              {me ? <Circle cx={at(me).x} cy={at(me).y} r={8} fill={mapStyle.me} stroke={mapStyle.line} strokeWidth={3} /> : null}
            </Svg>
            {labels?.(at, { left: size.w * AROUND, top: size.h * AROUND, right: size.w * (1 + AROUND), bottom: size.h * (1 + AROUND) - bottomInset - 18 })}
          </Animated.View>
        ) : null}
        <View style={{ position: "absolute", ...(i18n.language === "ar" ? { right: 0 } : { left: 0 }), bottom: bottomInset, paddingHorizontal: 6, backgroundColor: mapStyle.tag, pointerEvents: "none" }}>
          <AppText raw maxFontSizeMultiplier={1} style={{ fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, color: mapStyle.tagText }}>
            {picture ? "Copernicus Sentinel" : CREDIT}
          </AppText>
        </View>
      </View>
    </GestureDetector>
  );
}

/** Where the person is, if the phone may know it. It doesn't ask: the page around the map does. */
function useMyPlace(wanted: boolean): LatLng | null {
  const [place, setPlace] = useState<LatLng | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let sub: Location.LocationSubscription | undefined;
    let on = true;
    const look = async () => {
      if (!(await Location.getForegroundPermissionsAsync()).granted || !on || sub) return;
      const last = await Location.getLastKnownPositionAsync();
      if (last && on) setPlace({ latitude: last.coords.latitude, longitude: last.coords.longitude });
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 2, mayShowUserSettingsDialog: false }, (p) => setPlace({ latitude: p.coords.latitude, longitude: p.coords.longitude }));
      if (!on) sub.remove();
    };
    void look().catch(() => {});
    const again = setInterval(() => void look().catch(() => {}), 5000); // it may be allowed a moment later
    return () => {
      on = false;
      clearInterval(again);
      sub?.remove();
    };
  }, [wanted]);
  return place;
}
