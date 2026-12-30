// What the phone apps need to know at build time: only the backend's address. It comes from the private
// server/.env.release; nothing else in there is given on. .env.local (the laptop's own settings) isn't read.
export function phoneEnv(more = {}) {
  const before = { ...process.env };
  process.loadEnvFile(new URL("../../server/.env.release", import.meta.url));
  const address = new URL(process.env.BACKEND_URL).origin;
  if (!address.startsWith("https://")) throw new Error("Phones need an https address");
  return { ...before, EXPO_PUBLIC_API_URL: address, EXPO_NO_DOTENV: "1", ...more };
}
