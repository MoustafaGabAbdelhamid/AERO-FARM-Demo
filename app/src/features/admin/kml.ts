// Reads a KML file (Google Earth, Google My Maps "export to KML", SW Maps, QField) and
// returns one parcel per polygon Placemark. Points and lines are skipped and counted.
// KMZ (zipped KML) is not read: export as .kml instead.
import { areaHa, type LatLng } from "@/lib/geo";

export type KmlParcel = {
  name: string;
  geometry: { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] };
  areaHa: number;
  cropText: string | null; // what the file says about the crop (a "crop" field, or the description)
};

export type KmlResult = { docName: string | null; parcels: KmlParcel[]; skipped: number };

const tag = (name: string) => new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "gi");

function firstText(xml: string, name: string): string | null {
  const m = tag(name).exec(xml);
  return m ? decode(m[1]) : null;
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** "lng,lat[,alt] lng,lat ..." -> closed ring [[lng, lat], ...], or null if unusable. */
function ring(text: string): number[][] | null {
  const pts: number[][] = [];
  for (const tuple of text.trim().split(/\s+/)) {
    const [lng, lat] = tuple.split(",").map(Number);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
    pts.push([lng, lat]);
  }
  if (pts.length < 3) return null;
  const [f, l] = [pts[0], pts[pts.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) pts.push([f[0], f[1]]);
  return pts.length >= 4 ? pts : null;
}

function polygons(placemark: string): number[][][][] {
  const out: number[][][][] = [];
  for (const m of placemark.matchAll(tag("Polygon"))) {
    const body = m[1];
    const outerXml = tag("outerBoundaryIs").exec(body)?.[1];
    const outer = outerXml ? ring(firstText(outerXml, "coordinates") ?? "") : null;
    if (!outer) continue;
    const holes: number[][][] = [];
    for (const h of body.matchAll(tag("innerBoundaryIs"))) {
      const r = ring(firstText(h[1], "coordinates") ?? "");
      if (r) holes.push(r);
    }
    out.push([outer, ...holes]);
  }
  return out;
}

/** The crop written in a Placemark: an ExtendedData field named crop/Crop/محصول, else the description. */
function cropTextOf(placemark: string): string | null {
  for (const m of placemark.matchAll(/<(?:\w+:)?(?:Data|SimpleData)\b[^>]*name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:\w+:)?(?:Data|SimpleData)>/gi)) {
    if (/^(crop|crop_?en|crop_?name|crop_?type|محصول|المحصول)$/i.test(m[1].trim())) {
      const inner = firstText(m[2], "value") ?? decode(m[2]);
      if (inner) return inner.slice(0, 80);
    }
  }
  const head = placemark.split(/<(?:\w+:)?(?:Polygon|MultiGeometry)\b/i)[0];
  return firstText(head, "description")?.slice(0, 200) || null;
}

const toLatLng = ([lng, lat]: number[]): LatLng => ({ latitude: lat, longitude: lng });

export function parseKml(text: string): KmlResult {
  const docXml = tag("Document").exec(text)?.[1] ?? text;
  // The document's own name: the first <name> before any Placemark/Folder.
  const head = docXml.split(/<(?:\w+:)?(?:Placemark|Folder)\b/i)[0];
  const docName = firstText(head, "name");

  const parcels: KmlParcel[] = [];
  const used = new Map<string, number>();
  let skipped = 0;
  for (const pm of text.matchAll(tag("Placemark"))) {
    const xml = pm[1];
    const polys = polygons(xml);
    if (polys.length === 0) {
      skipped++;
      continue;
    }
    // Name: from the file, else "أرض N" (land N); repeated names get (2), (3) ...
    let name = (firstText(xml.split(/<(?:\w+:)?(?:Polygon|MultiGeometry)\b/i)[0], "name") || "").slice(0, 80);
    // The model's own KML names a parcel by its result ("#1 — Healthy (64.9%)"): keep only the number.
    const numbered = /^#(\d+)\s+—/.exec(name);
    if (numbered) name = `أرض ${numbered[1]}`;
    if (!name) name = `أرض ${parcels.length + 1}`;
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    if (n > 1) name = `${name} (${n})`;

    const area = polys.reduce((sum, p) => sum + areaHa(p[0].slice(0, -1).map(toLatLng)), 0);
    parcels.push({
      name,
      geometry: polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys },
      areaHa: area,
      cropText: cropTextOf(xml),
    });
  }
  return { docName, parcels, skipped };
}
