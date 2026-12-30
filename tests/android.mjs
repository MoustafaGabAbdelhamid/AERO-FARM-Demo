// Opens the app in Expo Go on the Android emulator, talking only to the test copy on this computer.
//   npm run up && node android.mjs      then use adb or the emulator's window. Ctrl+C stops it.
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { onlyLocal } from "./lib/address.mjs";
import { running } from "./lib/copy.mjs";

const copy = running();
if (!copy) throw new Error("Start the test copy first: npm run up");
onlyLocal(copy.url);
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? "", "Android/Sdk");
const adb = join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
// 127.0.0.1 on the phone leads to this computer.
const port = new URL(copy.url).port;
if (spawnSync(adb, ["reverse", `tcp:${port}`, `tcp:${port}`], { stdio: "inherit" }).status !== 0) throw new Error("No emulator is running");
spawn("npx", ["expo", "start", "--go", "--localhost", "--no-dev", "--minify", "--clear"], {
  cwd: fileURLToPath(new URL("../app/", import.meta.url)),
  shell: true,
  stdio: "inherit",
  env: { ...process.env, CI: "1", EXPO_PUBLIC_SUPABASE_URL: copy.url, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: copy.publicKey },
});
