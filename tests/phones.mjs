// One command for real phones on the same Wi-Fi: starts the backend with made-up farms and Expo. Scan the
// code with Expo Go. Ctrl+C stops Expo; npm run down removes the backend and its data.
//   npm run phones
import { spawnSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";

const wifi = Object.entries(networkInterfaces())
  .filter(([name]) => !/virtual|vethernet|vmware|docker|wsl|loopback/i.test(name))
  .flatMap(([, list]) => list)
  .find((a) => a.family === "IPv4" && !a.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))\./.test(a.address) && a.address !== "192.168.56.1")?.address;
if (!wifi) throw new Error("This computer isn't on a Wi-Fi");
process.env.PHONES = "1";
const { running, start } = await import("./lib/copy.mjs");
const { fill } = await import("./made-up/fill.mjs");
if (!running()) await fill(await start());
const address = `http://${wifi}:${new URL(running().url).port}`;
console.log(`\nBackend for phones: ${address}\nLogins: owner.one, inspector.one, moderator.one, admin.one (password in made-up/data.mjs)\n`);
spawnSync("npx", ["expo", "start", "--go", "--lan", "--clear"], {
  cwd: fileURLToPath(new URL("../app/", import.meta.url)),
  shell: true,
  stdio: "inherit",
  env: { ...process.env, REACT_NATIVE_PACKAGER_HOSTNAME: wifi, EXPO_PUBLIC_API_URL: address },
});
