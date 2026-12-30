// What the phone apps need to know at build time: only the backend's address and the
// private name of the place where installed apps look for updates. They come from the private
// server/.env.release; nothing else in there is given on. .env.local (the laptop's own settings) isn't read.
export function phoneEnv(more = {}) {
  const before = { ...process.env };
  process.loadEnvFile(new URL("../../server/.env.release", import.meta.url));
  const address = new URL(process.env.BACKEND_URL).origin;
  if (!address.startsWith("https://")) throw new Error("Phones need an https address");
  const channel = process.env.PHONE_CHANNEL;
  if (!/^phones-[0-9a-f]{24}$/.test(channel ?? "")) throw new Error("PHONE_CHANNEL is missing in server/.env.release: phones- and 24 random letters");
  return { ...before, PHONE_CHANNEL: channel, EXPO_PUBLIC_API_URL: address, EXPO_NO_DOTENV: "1", ...more };
}
