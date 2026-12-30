// The browser's map: satellite pictures with our shapes on top. Only for the web (phones have their own map).
// Drag it, use the wheel, two fingers, the + and − buttons, or the keyboard: arrows, + and −.
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { colors, fonts, mapStyle, radius, space } from "@/constants/theme";
import type { LatLng } from "@/lib/geo";
import { AppText } from "./AppText";
import { IconButton } from "./Button";

const TILE = 256;
const DEEPEST = 18; // the pictures of farmland end here; closer than this they are only drawn larger
const CLOSEST = 22;
const FARTHEST = 11;
const TILES = process.env.EXPO_PUBLIC_MAP_TILES ?? "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const CREDIT = "Esri, Maxar, Earthstar Geographics";

type Place = { x: number; y: number }; // the world as a square from 0 to 1, as map tiles are cut
type Look = { middle: Place; zoom: number };
export type ToScreen = (p: LatLng) => Place;

const world = (p: LatLng): Place => {
  const s = Math.sin((p.latitude * Math.PI) / 180);
  return { x: (p.longitude + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};
const between = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

function PictureUnder({ picture: p, toScreen }: { picture: NonNullable<Props["picture"]>; toScreen: ToScreen }) {
  const [a, b] = [toScreen({ latitude: p.north, longitude: p.west }), toScreen({ latitude: p.south, longitude: p.east })];
  return <img data-testid="farm-picture" src={p.uri} alt="" draggable={false} style={{ position: "absolute", left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y }} />;
}

type Props = {
  points: LatLng[]; // what must be visible at the start, and what the map stays near
  bottomInset?: number; // covered by a panel
  endInset?: number; // covered by a panel at the side
  picture?: { uri: string; south: number; west: number; north: number; east: number } | null; // instead of the tiles, without internet
  children: (toScreen: ToScreen, size: { w: number; h: number }) => ReactNode;
};

export function TileMap({ points, bottomInset = 0, endInset = 0, picture, children }: Props) {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [moved, setMoved] = useState<Look | null>(null); // null: still as it was framed
  const fingers = useRef(new Map<number, Place>());
  const dragged = useRef(0); // how far this touch went: a drag isn't a tap
  const rtl = i18n.language === "ar";

  const area = useMemo(() => {
    const all = points.map(world);
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    return { west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...ys), south: Math.max(...ys) };
  }, [points]);

  // The start: everything in the part that no panel covers.
  const framed = useMemo<Look>(() => {
    const w = Math.max(size.w - endInset - 56, 40);
    const h = Math.max(size.h - bottomInset - 56, 40);
    const zoom = between(Math.log2(Math.min(w / Math.max(area.east - area.west, 1e-9), h / Math.max(area.south - area.north, 1e-9)) / TILE), FARTHEST, CLOSEST);
    const scale = TILE * 2 ** zoom;
    return { zoom, middle: { x: (area.west + area.east) / 2 + ((rtl ? -1 : 1) * endInset) / 2 / scale, y: (area.north + area.south) / 2 + bottomInset / 2 / scale } };
  }, [area, size, bottomInset, endInset, rtl]);
  const look = moved ?? framed;
  const scale = TILE * 2 ** look.zoom;

  // The farm never gets lost: its middle stays within one window of the view.
  const go = (next: Look) => {
    const zoom = between(next.zoom, FARTHEST, CLOSEST);
    const [w, h] = [size.w / (TILE * 2 ** zoom) / 2, size.h / (TILE * 2 ** zoom) / 2];
    setMoved({ zoom, middle: { x: between(next.middle.x, area.west - w, area.east + w), y: between(next.middle.y, area.north - h, area.south + h) } });
  };
  const zoomBy = (steps: number, at: Place = { x: size.w / 2, y: size.h / 2 }) => {
    const zoom = between(look.zoom + steps, FARTHEST, CLOSEST);
    const after = TILE * 2 ** zoom;
    const [dx, dy] = [at.x - size.w / 2, at.y - size.h / 2];
    // The place under the pointer stays under it.
    go({ zoom, middle: { x: look.middle.x + dx / scale - dx / after, y: look.middle.y + dy / scale - dy / after } });
  };
  const slide = (dx: number, dy: number) => go({ zoom: look.zoom, middle: { x: look.middle.x - dx / scale, y: look.middle.y - dy / scale } });

  // The wheel moves the map, not the page. React can't stop the page from here, so it is asked directly.
  const wheel = useRef(zoomBy);
  useEffect(() => {
    wheel.current = zoomBy;
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const turn = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      wheel.current(between(-e.deltaY / 240, -1, 1), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener("wheel", turn, { passive: false });
    const watch = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    watch.observe(el);
    return () => {
      el.removeEventListener("wheel", turn);
      watch.disconnect();
    };
  }, []);

  const down = (e: PointerEvent) => {
    if (fingers.current.size === 0) dragged.current = 0;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const move = (e: PointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    const [dx, dy] = [now.x - was.x, now.y - was.y];
    dragged.current += Math.abs(dx) + Math.abs(dy);
    if (dragged.current < 5) return;
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    if (!other) return slide(dx, dy);
    const far = (p: Place) => Math.hypot(p.x - other.x, p.y - other.y);
    const r = box.current!.getBoundingClientRect();
    zoomBy(Math.log2(Math.max(far(now), 1) / Math.max(far(was), 1)), { x: (now.x + other.x) / 2 - r.left, y: (now.y + other.y) / 2 - r.top });
  };
  const up = (e: PointerEvent) => fingers.current.delete(e.pointerId);

  const KEYS: Record<string, () => void> = {
    ArrowLeft: () => slide(80, 0),
    ArrowRight: () => slide(-80, 0),
    ArrowUp: () => slide(0, 80),
    ArrowDown: () => slide(0, -80),
    "+": () => zoomBy(1),
    "=": () => zoomBy(1),
    "-": () => zoomBy(-1),
  };

  const toScreen: ToScreen = (p) => {
    const at = world(p);
    return { x: size.w / 2 + (at.x - look.middle.x) * scale, y: size.h / 2 + (at.y - look.middle.y) * scale };
  };

  // The tiles that this view needs, at the nearest whole zoom.
  const z = between(Math.round(look.zoom), 1, DEEPEST);
  const count = 2 ** z;
  const px = scale / count; // how large one tile is drawn
  const [left, top] = [look.middle.x * count - size.w / 2 / px, look.middle.y * count - size.h / 2 / px];
  const tiles = [];
  if (size.w > 0)
    for (let y = Math.max(0, Math.floor(top)); y <= Math.min(count - 1, Math.floor(top + size.h / px)); y++)
      for (let x = Math.floor(left); x <= Math.floor(left + size.w / px); x++) tiles.push({ x, y, key: `${z}/${y}/${x}` });

  return (
    <div
      ref={box}
      role="application"
      aria-label={t("map.name")}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
      onClickCapture={(e) => {
        if (dragged.current >= 5) e.stopPropagation(); // the end of a drag, not a tap
      }}
      onKeyDown={(e) => {
        const act = e.target === e.currentTarget ? KEYS[e.key] : undefined;
        if (!act) return;
        e.preventDefault();
        act();
      }}
      style={{ position: "absolute", inset: 0, overflow: "hidden", touchAction: "none", userSelect: "none", backgroundColor: mapStyle.ground, direction: "ltr" }}
    >
      {picture ? <PictureUnder picture={picture} toScreen={toScreen} /> : null}
      {(picture ? [] : tiles).map((tile) => (
        <img
          key={tile.key}
          src={TILES.replace("{z}", String(z)).replace("{y}", String(tile.y)).replace("{x}", String(tile.x))}
          alt=""
          draggable={false}
          onError={(e) => (e.currentTarget.style.visibility = "hidden")} // a missing picture: the ground stays, no broken sign
          style={{ position: "absolute", left: Math.round((tile.x - left) * px), top: Math.round((tile.y - top) * px), width: Math.ceil(px) + 1, height: Math.ceil(px) + 1 }}
        />
      ))}
      {size.w > 0 && points.length > 0 ? children(toScreen, size) : null}
      <View style={{ position: "absolute", top: space.md, ...(rtl ? { left: space.md + endInset } : { right: space.md + endInset }), borderRadius: radius.card, backgroundColor: colors.card, overflow: "hidden", boxShadow: `0 2px 8px ${colors.shadow}` }}>
        <IconButton icon="add" label={t("map.closer")} onPress={() => zoomBy(1)} />
        <IconButton icon="minus" label={t("map.farther")} onPress={() => zoomBy(-1)} />
      </View>
      <View style={{ position: "absolute", bottom: bottomInset > 0 ? bottomInset + 2 : 0, ...(rtl ? { right: 0 } : { left: 0 }), paddingHorizontal: 6, backgroundColor: mapStyle.tag, pointerEvents: "none" }}>
        <AppText raw style={{ fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, color: mapStyle.tagText }}>
          {CREDIT}
        </AppText>
      </View>
    </div>
  );
}
