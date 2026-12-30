// The made-up things by name, looked up once as the admin, so that a test reads like a sentence.
import { FARMS, PEOPLE } from "../made-up/data.mjs";
import { login } from "./server.mjs";

const admin = await login("admin.one");
const [farms, parcels, people] = await Promise.all([admin.farms(), admin.parcels(), admin.people()]);

export const farm = Object.fromEntries(Object.entries(FARMS).map(([k, f]) => [k, farms.find((x) => x.name === f.name).id]));
export const parcel = Object.fromEntries(
  Object.entries(FARMS).flatMap(([k, f]) => Object.entries(f.parcels).map(([p, made]) => [p, parcels.find((x) => x.farm === farm[k] && x.name === made.name).id])),
);
export const who = Object.fromEntries(Object.keys(PEOPLE).map((u) => [u, people.find((p) => p.username === u).id]));

const nameOf = new Map([...Object.entries(farm), ...Object.entries(parcel)].map(([k, id]) => [id, k]));
/** Ids as sorted short names: ["canal", "long"]. */
export const names = (list, key = "id") => [...new Set(list.map((x) => nameOf.get(x[key]) ?? x[key]))].sort();
