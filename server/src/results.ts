// npm run results <farm id> <file.json>    loads the final model's results of one week for one farm
//
// From then on the farm gets no more weeks of the trial model. The week's saved picture values and what the
// owners did about their alerts stay. The file:
//   { "picture": "2027-02-03", "model": "final-1",
//     "parcels": [{ "name": "…", "state": "healthy", "cause": null, "state_1": "…", "cause_1": null, "state_2": "…",
//                   "cause_2": null, "score": 71, "veg": 70, "chl": 68, "wat": 75, "sal": 90 }],
//     "squares": [["parcel name", longitude, latitude, "now", "next week", "in 2 weeks", cause, cause, cause, score, veg, chl, wat, sal]] }
// States: healthy, not_healthy, transition, no_data. Causes: vegetation, chlorophyll, water, salinity or null.
import { readFile } from "node:fs/promises";

import { owner, pool } from "./db.ts";

const [farm, path] = process.argv.slice(2);
if (!farm || !path) {
  console.error("npm run results <farm id> <file.json>");
  process.exit(1);
}
const file = JSON.parse(await readFile(path, "utf8")) as { picture: string; model: string; parcels: unknown[]; squares: unknown[] };
const [r] = await owner("select private.load_model_run($1, $2, $3, $4::jsonb, $5::jsonb) as loaded", [farm, file.picture, file.model, JSON.stringify(file.parcels), JSON.stringify(file.squares)]);
console.log("loaded:", r!.loaded);
await pool.end();
