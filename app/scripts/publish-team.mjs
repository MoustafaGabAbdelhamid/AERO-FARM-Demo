// Publishes the phone app for the team: npm run publish:team
//   for Expo Go (iPhones and Android), on the branch "preview"
//   --installed   for the installed Android app instead, in its private channel
//   --no-deploy   only builds it into dist/
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { phoneEnv } from "./release-env.mjs";

const installed = process.argv.includes("--installed");
const env = phoneEnv(installed ? { APP_BUILD: "installed" } : {});
const run = (command) => execSync(command, { stdio: "inherit", env });
run(`npx expo export --clear ${installed ? "" : "--platform ios "}--platform android --output-dir dist`);

// Everybody who has the link can read this package. So: our address is in it, and nothing secret or old.
const files = readdirSync("dist", { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(hbc|js|json)$/.test(f.name));
const all = files.map((f) => readFileSync(join(f.parentPath, f.name), "latin1")).join("\n");
if (!all.includes(env.EXPO_PUBLIC_API_URL)) throw new Error("The backend's address isn't in the app");
for (const word of [/supabase\.co/, /postgres(ql)?:\/\//, /BACKUP_PASSWORD|LOGIN_SECRET/]) if (word.test(all)) throw new Error(`This shouldn't be in the app: ${word}`);

if (!process.argv.includes("--no-deploy")) run(`npx eas-cli@latest update --skip-bundler --input-dir dist ${installed ? `--channel ${env.PHONE_CHANNEL}` : "--branch preview"} --environment preview --message "${process.env.npm_config_message ?? "New version"}" --non-interactive`);
