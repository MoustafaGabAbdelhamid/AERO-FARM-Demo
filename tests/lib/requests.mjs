import { visit } from "../made-up/visit.mjs";
import { parcel, who } from "./names.mjs";
import { login } from "./server.mjs";

/** A new request for inspector.one, on a square that nobody asked for yet. */
export async function newRequest(name, photos) {
  const admin = await login("admin.one");
  const moderator = await login("moderator.one");
  const me = await login("inspector.one");
  const earlier = new Set((await me.requests()).map((r) => r.id));
  const squares = await moderator.squares(parcel[name]);
  for (let tries = 0; tries < 30; tries++) {
    const s = squares[Math.floor(Math.random() * squares.length)];
    await visit(admin, moderator, who["inspector.one"], [{ parcel: parcel[name], x: s.x, y: s.y, photos }]); // makes nothing on a square that is asked already
    const made = (await me.requests()).find((r) => !earlier.has(r.id));
    if (made) return made;
  }
  throw new Error(`no free square on ${name}`);
}
