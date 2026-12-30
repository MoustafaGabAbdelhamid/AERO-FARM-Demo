// Every person sees only their own farms and parcels.
import assert from "node:assert/strict";
import { test } from "node:test";

import { names, parcel, who } from "../lib/names.mjs";
import { login, NO_PROFILE, Refused, visitor } from "../lib/server.mjs";

const GREEN = ["canal", "house", "long", "palm", "south"];
const SEES = {
  "admin.one": { farms: ["green", "hill"], parcels: [...GREEN, "east", "west"] },
  "moderator.one": { farms: ["green", "hill"], parcels: [...GREEN, "east", "west"] },
  "moderator.two": { farms: ["green"], parcels: ["canal"] },
  "inspector.one": { farms: ["green"], parcels: GREEN },
  "inspector.two": { farms: ["hill"], parcels: ["east", "west"] },
  "owner.one": { farms: ["green"], parcels: ["canal", "long"] },
  "owner.two": { farms: ["green", "hill"], parcels: ["canal", "east", "house"] },
  "owner.new": { farms: [], parcels: [] },
  "owner.off": { farms: [], parcels: [] },
  [NO_PROFILE]: { farms: [], parcels: [] },
};

for (const [username, sees] of Object.entries(SEES))
  test(`${username} sees ${sees.parcels.length ? sees.parcels.join(", ") : "no parcels"}`, async () => {
    const me = await login(username);
    // The admin also sees what other tests add.
    const known = (list) => (username === "admin.one" ? list.filter((n) => !/^[0-9a-f]{8}-/.test(n)) : list);
    assert.deepEqual(known(names(await me.farms())), [...sees.farms].sort());
    assert.deepEqual(known(names(await me.parcels())), [...sees.parcels].sort());
    const results = username === "admin.one" || /^(moderator|owner)/.test(username);
    const withResults = results ? sees.parcels.filter((p) => GREEN.includes(p)).sort() : []; // nothing of the model for inspectors
    const states = (await me.states()).filter((s) => names([s], "parcel").every((n) => GREEN.includes(n)));
    assert.deepEqual(names(states, "parcel"), withResults);
    assert.deepEqual([...new Set(states.map((s) => s.when))].sort(), withResults.length === 0 ? [] : username.startsWith("owner") ? ["now"] : ["in 2 weeks", "next week", "now"]);
    const history = username === "admin.one" || username.startsWith("moderator");
    for (const p of ["canal", "south"]) {
      const squares = await me.squares(parcel[p]);
      assert.equal(squares.length > 0, withResults.includes(p), `squares of ${p}`);
      if (history) assert.equal((await me.history(parcel[p])).length, withResults.includes(p) ? 13 : 0, `history of ${p}`);
      else await assert.rejects(me.history(parcel[p]), Refused);
    }
  });

test("a visitor gets nothing", async () => {
  const nobody = visitor();
  for (const ask of ["farms", "parcels", "states", "people", "access", "alerts", "requests", "reports", "crops", "sensorBoxes"])
    await assert.rejects(nobody[ask](), Refused, ask);
  await assert.rejects(nobody.squares(parcel.canal), Refused);
});

test("a wrong password and an unknown username are refused", async () => {
  await assert.rejects(login("owner.one", "wrong-password"), Refused);
  await assert.rejects(login("nobody.at.all"), Refused);
});

test("people see other people only as far as their work needs", async () => {
  const sees = async (username) => (await (await login(username)).people()).map((p) => p.username).sort();
  const all = await sees("admin.one");
  assert.ok(Object.keys(who).every((username) => all.includes(username)));
  assert.deepEqual(await sees("owner.one"), ["owner.one"]);
  assert.deepEqual(await sees("inspector.one"), ["inspector.one"]);
  assert.deepEqual(await sees(NO_PROFILE), []);
  assert.deepEqual(await sees("moderator.two"), ["moderator.two"]); // names of owners come with the parcel, without numbers
});
