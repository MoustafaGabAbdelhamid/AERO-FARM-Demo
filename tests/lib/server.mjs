// One way to act as a person on the test copy (see server-ours.mjs).
import { PASSWORD as MADE_UP } from "../made-up/data.mjs";
import { onlyLocal } from "./address.mjs";
import { running } from "./copy.mjs";

/** The server said no. */
export class Refused extends Error {}

const copy = running();
if (!copy) throw new Error("There is no test copy. Run: npm test (or npm run up)");
if (process.env.MADE_UP_AT) {
  // A new server, still filled with the made-up farms, before real data goes there. It has to prove that:
  // the made-up admin can log in, which works nowhere else. Only for tests that don't need the database.
  copy.url = process.env.MADE_UP_AT;
  const headers = { "content-type": "application/json", "x-aerofarm-version": "9.0.0", "x-aerofarm-client": "phone" };
  const login = await fetch(`${copy.url}/v1/login`, { method: "POST", headers, body: JSON.stringify({ username: "admin.one", password: MADE_UP }) });
  if (!login.ok) throw new Error("The tests refuse to run: this server doesn't hold the made-up farms");
} else onlyLocal(copy.url);

const server = await import(`./server-${copy.kind}.mjs`).then((m) => m.connect(copy, Refused));

export const { visitor, login, signUp, PASSWORD, NO_PROFILE } = server;
