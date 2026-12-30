// Lets the admin choose a KML file, and reads its shapes.
import * as DocumentPicker from "expo-document-picker";

import type { LatLng } from "@/lib/geo";
import { parseKml, type KmlParcel, type KmlResult } from "./kml";

export type Picked = { name: string; text: string; result: KmlResult };

/** null: nothing was chosen. error: a text under "admin.import". */
export async function pickKml(): Promise<Picked | { error: "kmz" | "noShapes" | "readFailed" } | null> {
  const answer = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
  const file = answer.canceled ? undefined : answer.assets[0];
  if (!file) return null;
  if (/\.kmz$/i.test(file.name)) return { error: "kmz" };
  try {
    const text = file.file ? await file.file.text() : await (await fetch(file.uri)).text();
    const result = parseKml(text);
    return result.parcels.length === 0 ? { error: "noShapes" } : { name: file.name, text, result };
  } catch {
    return { error: "readFailed" };
  }
}

/** The outer borders of a shape from the file. */
export function ringsOf({ geometry: g }: KmlParcel): LatLng[][] {
  return (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map((polygon) => polygon[0].map(([longitude, latitude]) => ({ latitude, longitude })));
}
