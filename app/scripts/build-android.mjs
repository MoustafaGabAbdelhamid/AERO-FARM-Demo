// Builds the app that is installed on Android: npm run build:android
// Expo's servers build it from the last commit and answer with a link to the file. Only needed when something
// in the phone's part changes (a new package, icon or permission). Everything else reaches the installed app
// by `npm run publish:team -- --installed`.
// Google Maps and push messages: put GOOGLE_MAPS_KEY and GOOGLE_SERVICES_JSON (the full path of Firebase's file)
// into server/.env.release. Without them the app draws its own map and sends no messages.
import { execSync } from "node:child_process";

import { phoneEnv } from "./release-env.mjs";

const env = phoneEnv({ APP_BUILD: "installed" });
const run = (command, options = { stdio: "inherit" }) => execSync(command, { env, ...options });
if (run("git status --porcelain -- .", { encoding: "utf8" }).trim()) throw new Error("Commit first: Expo builds the last commit");
// The builder needs these as well. They aren't in eas.json, because that file is public.
for (const name of ["EXPO_PUBLIC_API_URL", "PHONE_CHANNEL", "GOOGLE_MAPS_KEY", "GOOGLE_SERVICES_JSON"].filter((n) => env[n]))
  run(`npx eas-cli@latest env:create preview --name ${name} --value ${env[name]} ${name.endsWith("JSON") ? "--type file --visibility secret" : "--visibility sensitive"} --scope project --force --non-interactive`, { stdio: ["ignore", "ignore", "inherit"] });
run(`npx eas-cli@latest build --platform android --profile team ${process.argv.slice(2).join(" ")}`);
