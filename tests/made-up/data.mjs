// The made-up farms and people. No real person, farm or place: the farms lie in the empty desert.
// The same names are in the design (docs/design), so a screen can be compared with its picture.

/** For every made-up login. It works only on the throwaway copy. */
export const PASSWORD = "made-up-2026";

// username: [role, name, English name, phone]
export const PEOPLE = {
  "admin.one": ["admin", "المسؤول ١", "Admin 1", "01055500100"],
  "moderator.one": ["moderator", "مشرف ١", "Moderator 1", "01055500102"],
  "moderator.two": ["moderator", "مشرف ٢", "Moderator 2", "01055500103"],
  "inspector.one": ["inspector", "مفتش ١", "Inspector 1", "01055500104"],
  "inspector.two": ["inspector", "مفتش ٢", "Inspector 2", "01055500105"],
  "owner.one": ["farm_owner", "مالك مزرعة ١", "Farm Owner 1", "01055500101"],
  "owner.two": ["farm_owner", "مالك مزرعة ٢", "Farm Owner 2", null],
  "owner.new": ["farm_owner", "مالك مزرعة ٣", "Farm Owner 3", null], // no parcels yet
  "owner.off": ["farm_owner", "مالك مزرعة ٤", "Farm Owner 4", null], // switched off
};
/** A login whose profile is gone. */
export const NO_PROFILE = "nobody.one";

// Corners in squares of 10 m, x to the east and y to the south.
const PARCELS = {
  canal: { name: "أرض الترعة", en: "Canal parcel", crop: "Wheat", corners: [[26, 18], [41, 18], [41, 29], [26, 30]] },
  palm: { name: "أرض النخل", en: "Palm parcel", crop: null, corners: [[42, 18], [56, 17], [56, 29], [42, 29]] },
  long: { name: "الأرض الطويلة", en: "Long parcel", crop: "Clover", corners: [[26, 32], [37, 31], [37, 45], [26, 45]] },
  house: { name: "أرض البيت", en: "House parcel", crop: "Sugar beet", corners: [[38, 31], [56, 31], [56, 38], [38, 38]] },
  south: { name: "الأرض القبلية", en: "South parcel", crop: "Onion", corners: [[38, 40], [56, 40], [57, 46], [38, 46]] },
};
const EMPTY = {
  east: { name: "أرض شرقية", en: "East parcel", crop: "Maize", corners: [[0, 0], [12, 0], [12, 10], [0, 10]] },
  west: { name: "أرض غربية", en: "West parcel", crop: "Wheat", corners: [[14, 0], [26, 0], [26, 10], [14, 10]] },
};
export const FARMS = {
  green: { name: "المزرعة الخضراء", en: "Green Farm", governorate: "Giza", at: [28.7, 22.5], parcels: PARCELS }, // 13 weeks of results
  hill: { name: "مزرعة التل", en: "Hill Farm", governorate: "Beheira", at: [28.8, 22.6], parcels: EMPTY }, // no results yet
};

/** Who gets what: [username, farm, parcel]. No parcel = the whole farm. */
export const GIVEN = [
  ["moderator.one", "green"],
  ["moderator.one", "hill"],
  ["moderator.two", "green", "canal"],
  ["inspector.one", "green"],
  ["inspector.two", "hill"],
  ["owner.one", "green", "canal"],
  ["owner.one", "green", "long"],
  ["owner.two", "green", "canal"], // shares it with owner.one
  ["owner.two", "green", "house"],
  ["owner.two", "hill", "east"],
  ["owner.off", "green", "south"],
];

/** A parcel's border as GeoJSON. */
export function border([lng, lat], corners) {
  const ring = corners.map(([x, y]) => [lng + (x * 10) / (111320 * Math.cos((lat * Math.PI) / 180)), lat - (y * 10) / 110574]);
  return { type: "Polygon", coordinates: [[...ring, ring[0]]] };
}

// How bad each square is, 0 (fine) to 1, from a few round patches: [x, y, radius, how bad].
const PATCHES = {
  canal: { rest: 0.3, weak: "water", patches: [[33.5, 24, 7.6, 0.74], [33, 24.4, 5.4, 0.92], [32, 25, 2.4, 1.05]], from: 3 },
  long: { rest: 0.08, weak: "chlorophyll", patches: [[29, 42, 2.6, 0.45]], from: 9 },
  house: { rest: 0.9, weak: "water", patches: [[50, 34.5, 6, 1.1]], from: 6 },
  south: { rest: 0.52, weak: "vegetation", patches: [[42, 43, 4.4, 0.1], [52, 43, 2.4, 0.8]], from: 5 },
};
const CLOUDY = [2, 6]; // weeks ago with clouds over everything

const wobble = (x, y, k) => Math.abs(Math.sin(x * 12.9 + y * 78.2 + k * 3.7) * 43758.5) % 1;

/**
 * The four measures of one square some weeks ago; week -1 and -2 are the forecasts.
 * null = clouds. Trouble starts `from` weeks ago and grows.
 */
export function measures(parcel, crop, x, y, weeksAgo) {
  if (CLOUDY.includes(weeksAgo)) return null;
  const w = wobble(x, y, 1) * 8 - 4;
  if (!crop) return { vegetation: 12 + w, chlorophyll: 6 + w / 2, water: 8 + w / 2, salinity: 40 + w };
  const p = PATCHES[parcel] ?? { rest: 0.1, weak: "water", patches: [], from: 0 };
  let bad = p.rest;
  for (const [px, py, r, b] of p.patches) if (Math.hypot(x - px, y - py) + wobble(x, y, 2) * 0.9 < r) bad = b;
  const grown = p.from ? Math.min(1.1, Math.max(0.15, 1 - weeksAgo / p.from)) : 1;
  const down = (most) => Math.max(0, Math.min(100, 84 - most * bad * grown + w));
  const of = (m) => down(m === p.weak ? 78 : 42);
  return { vegetation: of("vegetation"), chlorophyll: of("chlorophyll"), water: of("water"), salinity: down(20) };
}
