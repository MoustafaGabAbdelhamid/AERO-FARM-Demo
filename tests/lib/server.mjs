// One way to act as a person, whatever the server is. Today it is Supabase. The new backend gets its
// own file with the same functions, and then the same tests run against both.
import { onlyLocal } from "./address.mjs";
import { running } from "./copy.mjs";

/** The server said no. */
export class Refused extends Error {}

const copy = running();
if (!copy) throw new Error("There is no test copy. Run: npm test (or npm run up)");
onlyLocal(copy.url);

const server = await import(`./server-${copy.kind}.mjs`).then((m) => m.connect(copy, Refused));

export const { visitor, login, signUp, PASSWORD, NO_PROFILE } = server;
