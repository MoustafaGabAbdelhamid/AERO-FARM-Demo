// By hand, with internet: node pictures.mjs
// Reads one real week for a made-up farm that lies on both sides of a map zone border (30° E), from each of the
// two picture sources, and compares them square by square.
import { SETTINGS, sql } from "./lib/copy-ours.mjs";
import { login } from "./lib/server.mjs";

Object.assign(process.env, SETTINGS);
const { readWeek, SOURCES } = await import("../server/src/satellite.ts");
const admin = await login("admin.one");
const box = (x) => ({ type: "Polygon", coordinates: [[[x, 30.6], [x + 0.0015, 30.6], [x + 0.0015, 30.6015], [x, 30.6015], [x, 30.6]]] });
const farm = await admin.addFarm({ name: `مزرعة الحد ${Date.now() % 1e6}`, governorate: 1, parcels: [{ name: "الغرب", crop_id: 1, geometry: box(29.997) }, { name: "الشرق", crop_id: 1, geometry: box(30.001) }] });
const monday = new Date(Date.now() - ((new Date().getUTCDay() + 6) % 7) * 86_400_000);
const values = {};
for (let back = 1; back < 8 && Object.keys(values).length < 2; back++) {
  const week = new Date(monday - back * 7 * 86_400_000).toISOString().slice(0, 10);
  for (const source of SOURCES) {
    const from = Date.now();
    const result = await readWeek(farm, week, [source]);
    console.log(week, source.name, result, `${Math.round((Date.now() - from) / 1000)} s`);
    if (result !== "read") break;
    values[source.name] = JSON.parse(sql(`select json_agg(json_build_array(p.name, r.picture_date, round(i.ndvi::numeric, 3), round(i.b2::numeric, 4), round(i.b11::numeric, 4)) order by p.name, i.pixel_x, i.pixel_y) from private.model_inputs i join public.parcels p on p.id = i.parcel_id join public.weekly_runs r on r.id = i.run_id where r.farm_id = '${farm}'`));
    sql(`delete from public.weekly_runs where farm_id = '${farm}'`);
  }
}
const [a, b] = Object.values(values);
console.log("squares", a.length, b.length, "different", a.filter((v, i) => JSON.stringify(v) !== JSON.stringify(b[i])).length, "e.g.", a[5], b[5]);
import("node:fs").then((fs) => fs.writeFileSync(process.argv[2] ?? "farm.png", Buffer.from(sql(`select encode(image, 'base64') from public.farm_pictures where farm_id = '${farm}'`), "base64")));
console.log("parcels", [...new Set(a.map((v) => v[0]))]);
setTimeout(() => process.exit(0), 1000);
