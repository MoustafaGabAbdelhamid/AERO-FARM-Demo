// Takes a picture of every screen, as every role: node tour.mjs [en|ar] [light|dark] [role] [small]
// The pictures are in tests/shots/. Needs a running copy (npm run up). --built skips building the app.
import { mkdirSync, rmSync } from "node:fs";

import { build, open } from "./lib/app.mjs";
import { farm, parcel, who } from "./lib/names.mjs";
import { login } from "./lib/server.mjs";

const args = process.argv.slice(2);
const languages = args.includes("en") ? ["en"] : args.includes("ar") ? ["ar"] : ["en", "ar"];
const looks = args.includes("light") ? ["light"] : args.includes("dark") ? ["dark"] : ["light", "dark"];
const size = args.includes("small") ? { width: 360, height: 640 } : { width: 390, height: 844 };

const requests = await (await login("inspector.one")).requests();
const request = (p) => `/inspect/${requests.find((r) => r.parcel === parcel[p]).id}`;
const canal = requests.find((r) => r.parcel === parcel.canal);

export const SCREENS = {
  visitor: [["login", "/login"]],
  "owner.one": [["home", "/"], ["parcel", `/field/${parcel.canal}`], ["healthy", `/field/${parcel.long}`], ["alerts", "/alerts"], ["account", "/account"]],
  "owner.two": [["farms", "/"], ["nopicture", `/field/${parcel.east}`]],
  "owner.new": [["empty", "/"], ["alerts", "/alerts"]],
  "inspector.one": [["home", "/"], ["farm", `/farm?id=${farm.green}`], ["waiting", request("canal")], ["rejected", request("house")], ["sent", request("long")], ["approved", request("south")]],
  "moderator.one": [["home", "/"], ["farm", `/farm?id=${farm.green}`], ["parcel", `/field/${parcel.canal}`], ["history", `/history?id=${parcel.canal}`], ["nofarm", `/farm?id=${farm.hill}`]],
  "admin.one": [["home", "/"], ["photos", "/admin/photos"], ["farms", "/admin/farms"], ["farm", `/admin/farm?id=${farm.green}`], ["import", "/admin/import"], ["people", "/admin/people"], ["owner", `/admin/person/${who["owner.one"]}`], ["inspector", `/admin/person/${who["inspector.one"]}`], ["sensors", "/admin/sensors"]],
};

const shots = new URL("./shots/", import.meta.url);
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
if (!args.includes("--built")) build();
const app = await open();
const roles = Object.entries(SCREENS).filter(([role]) => !args.some((a) => a in SCREENS || a.endsWith("*")) || args.some((a) => a === role || (a.endsWith("*") && role.startsWith(a.slice(0, -1)))));
for (const language of languages)
  for (const look of looks)
    await Promise.all(
      roles.map(async ([role, screens]) => {
        const phone = await app.phone({ language, dark: look === "dark", ...size, at: canal.middle });
        if (role !== "visitor") {
          await phone.logIn(role);
          await phone.page.waitForURL((u) => !u.pathname.startsWith("/login"));
        }
        for (const [name, path] of screens) {
          await phone.go(path);
          await phone.page.waitForLoadState("networkidle");
          await phone.page.waitForTimeout(500);
          await phone.shot(`${role.split(".")[0]}-${name}-${language}-${look}`);
          // The rest of a long page, as a second picture.
          const more = await phone.page.evaluate(() => {
            const s = [...document.querySelectorAll("div")].filter((d) => d.scrollHeight > d.clientHeight + 60 && ["auto", "scroll"].includes(getComputedStyle(d).overflowY) && d.clientWidth > 200).sort((a, b) => b.clientHeight - a.clientHeight)[0];
            if (!s) return false;
            s.scrollTop = s.scrollHeight;
            return true;
          });
          if (more) {
            await phone.page.waitForTimeout(250);
            await phone.shot(`${role.split(".")[0]}-${name}-${language}-${look}-2`);
          }
        }
        if (phone.problems.length) console.log(role, language, look, phone.problems);
        await phone.close();
      }),
    );
await app.close();
