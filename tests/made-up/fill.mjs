// Fills an empty copy with the made-up farms and people, whatever kind of server it is. What no person can
// do in the app (results of pictures, the first logins) goes straight into the database: owner.
import { readFileSync } from "node:fs";

import { onlyLocal } from "../lib/address.mjs";
import { border, FARMS, GIVEN, measures, NO_PROFILE, PASSWORD, PEOPLE } from "./data.mjs";
import { visit } from "./visit.mjs";

const DAY = 86_400_000;
const day = (d) => d.toISOString().slice(0, 10);

export async function fill(copy) {
  onlyLocal(copy.url);
  const { connect, ownerOf } = await import(`../lib/server-${copy.kind}.mjs`);
  const owner = ownerOf(copy);
  const id = await owner.makePeople([
    ...Object.entries(PEOPLE).map(([username, [role, full_name, name_en, phone]]) => ({ username, role, full_name, name_en, phone })),
    { username: NO_PROFILE },
  ], PASSWORD);

  const server = connect(copy, Error);
  const admin = await server.login("admin.one");
  const crop = Object.fromEntries((await admin.crops()).map((c) => [c.name, c.id]));
  const governorate = Object.fromEntries((await admin.governorates()).map((g) => [g.name, g.id]));

  const farm = {};
  const parcel = {};
  for (const [key, f] of Object.entries(FARMS)) {
    farm[key] = await admin.addFarm({
      name: f.name,
      governorate: governorate[f.governorate],
      parcels: Object.values(f.parcels).map((p) => ({ name: p.name, crop_id: p.crop && crop[p.crop], geometry: border(f.at, p.corners) })),
    });
    await admin.nameInEnglish("farms", farm[key], f.en);
  }
  for (const p of await admin.parcels())
    for (const [key, f] of Object.entries(FARMS)) for (const [k, made] of Object.entries(f.parcels)) if (p.farm === farm[key] && p.name === made.name) {
        parcel[k] = p.id;
        await admin.nameInEnglish("parcels", p.id, made.en);
      }

  await results(owner, farm.green, parcel);
  for (const [who, f, p] of GIVEN) await admin.give(id[who], farm[f], p ? parcel[p] : null);
  await owner.switchOff(id["owner.off"]);

  await reports(server, admin, id, parcel, crop);

  const box = await admin.addSensorBox(parcel.canal, "صندوق الحديقة ١");
  await owner.insert("sensor_readings", [{ device_id: box, soil_moisture_pct: 18, air_temp_c: 21, air_humidity_pct: 55, battery_v: 3.9 }]);
}

/** Healthy or not, by the rule of the database: a score of at least 48, and no measure below 35. */
function judge(m, crop) {
  if (!m) return { state: "no_data" };
  const score = 0.35 * m.vegetation + 0.35 * m.chlorophyll + 0.3 * m.water;
  const least = Math.min(m.vegetation, m.chlorophyll, m.water);
  if (!crop) return { state: "transition", score };
  if (score >= 48 && least >= 35) return { state: "healthy", score };
  return { state: "not_healthy", score, cause: ["water", "chlorophyll", "vegetation"].find((k) => m[k] === least) };
}

/** 13 weeks of pictures of the Green Farm. The newest is from two days ago. */
async function results(owner, farm, parcel) {
  const all = await owner.pixels(parcel.canal);
  const west = Math.min(...all.map((p) => p.pixel_x));
  const north = Math.max(...all.map((p) => p.pixel_y));
  const squares = [];
  for (const [key, p] of Object.entries(FARMS.green.parcels)) {
    for (const s of await owner.pixels(parcel[key])) squares.push({ key, crop: p.crop, ...s, x: (s.pixel_x - west) / 10 + 26.5, y: (north - s.pixel_y) / 10 + 18.5 });
  }
  for (let week = 12; week >= 0; week--) {
    const picture = new Date(Date.now() - (2 + week * 7) * DAY);
    const monday = new Date(picture.getTime() - ((picture.getUTCDay() + 6) % 7) * DAY);
    const run = (await owner.insert("weekly_runs", [{ farm_id: farm, week_start: day(monday), picture_date: day(picture), source: "ndvi_rule", model_version: "made-up" }], true))[0];
    const rows = squares.map((s) => {
      const m = measures(s.key, s.crop, s.x, s.y, week);
      const now = judge(m, s.crop);
      const [w1, w2] = [1, 2].map((k) => judge(m && measures(s.key, s.crop, s.x, s.y, week - k < 0 ? week - k : week), s.crop));
      return {
        run_id: run.id, parcel_id: parcel[s.key], pixel_x: s.pixel_x, pixel_y: s.pixel_y,
        now: now.state, week_1: w1.state, week_2: w2.state,
        score: now.score ?? null, vegetation: m?.vegetation ?? null, chlorophyll: m?.chlorophyll ?? null, water: m?.water ?? null, salinity: m?.salinity ?? null,
        cause: now.cause ?? null, cause_week_1: w1.cause ?? null, cause_week_2: w2.cause ?? null,
      };
    });
    await owner.insert("pixel_results", rows);
    await owner.insert("parcel_status", Object.values(parcel).flatMap((id) => parcelStates(run.id, id, rows.filter((r) => r.parcel_id === id))));
  }
}

/**
 * A parcel's own state, by the rule of the database (migration 20261223090000): now from the average
 * of its squares, and the forecasts from what more than half of the squares will be.
 */
function parcelStates(run_id, parcel_id, squares) {
  if (!squares.length) return [];
  const average = (k) => squares.reduce((sum, s) => sum + s[k], 0) / squares.length;
  const base = { run_id, parcel_id, pixel_count: squares.length };
  const most = (list) => list.filter(Boolean).sort((a, b) => list.filter((x) => x === b).length - list.filter((x) => x === a).length)[0] ?? null;
  const forecast = (horizon, state, cause) => {
    const status = most(squares.map((s) => s[state]));
    return { ...base, horizon, status, no_data_share: status === "no_data" ? 1 : 0, main_cause: status === "not_healthy" ? most(squares.map((s) => s[cause])) : null, score: null, vegetation: null, chlorophyll: null, water: null, salinity: null };
  };
  const clouds = squares[0].now === "no_data";
  const m = clouds ? null : { vegetation: average("vegetation"), chlorophyll: average("chlorophyll"), water: average("water"), salinity: average("salinity") };
  const now = judge(m, squares[0].now !== "transition");
  return [
    { ...base, horizon: "now", status: now.state, no_data_share: clouds ? 1 : 0, main_cause: now.cause ?? null, score: now.score ?? null, vegetation: m?.vegetation ?? null, chlorophyll: m?.chlorophyll ?? null, water: m?.water ?? null, salinity: m?.salinity ?? null },
    forecast("week_1", "week_1", "cause_week_1"),
    forecast("week_2", "week_2", "cause_week_2"),
  ];
}

/** Four requests for inspector.one, one in each state, made the way people make them. */
async function reports(server, admin, id, parcel, crop) {
  const inspector = await server.login("inspector.one");
  const moderator = await server.login("moderator.one");
  const wanted = { canal: "waiting", long: "sent", south: "approved", house: "rejected" };
  const ask = async (who, key, photos) => {
    const all = await moderator.squares(parcel[key]);
    const s = all.length ? all[Math.floor(all.length / 2)] : null;
    if (s) await visit(admin, moderator, id[who], [{ parcel: parcel[key], x: s.x, y: s.y, photos }]);
  };
  for (const key of Object.keys(wanted)) await ask("inspector.one", key, 2);

  const photo = readFileSync(new URL("../files/onion.jpg", import.meta.url));
  for (const [key, state] of Object.entries(wanted)) {
    if (state === "waiting") continue;
    const request = (await inspector.requests()).find((r) => r.parcel === parcel[key]);
    const photos = [await inspector.uploadPhoto(request.id, photo), await inspector.uploadPhoto(request.id, photo)];
    await inspector.sendReport({ request: request.id, at: request.middle, crop: crop.Onion, note: "الأوراق صفراء بالقرب من الترعة.", photos });
    if (state === "sent") continue;
    const report = (await admin.reports()).find((r) => r.request === request.id);
    await admin.review(report.id, state === "approved", state === "rejected" ? "الصور مظلمة جدًا. من فضلك اذهب نهارًا." : null);
  }
}
