// What a person's own rights can read in the database itself, as if there was no backend in between.
import assert from "node:assert/strict";
import { test } from "node:test";

import { parcel, who } from "../lib/names.mjs";
import { sql } from "../lib/copy-ours.mjs";
import { login, Refused } from "../lib/server.mjs";
import { inDatabase } from "../lib/server-ours.mjs";

const RESULTS = ["public.parcel_status", "public.pixel_results", "public.weekly_runs", "public.cloudy_weeks", "public.current_states()", `public.parcel_squares('${parcel.canal}')`];

test("owners and inspectors read no scores, forecasts, history or full squares", () => {
  for (const person of ["owner.one", "owner.two", "inspector.one", "owner.off"])
    for (const table of RESULTS) assert.deepEqual(inDatabase(who[person], `select 1 from ${table} limit 3`), [], `${person}: ${table}`);
  for (const table of RESULTS.filter((t) => !t.includes("cloudy"))) assert.ok(inDatabase(who["moderator.one"], `select 1 from ${table} limit 3`).length > 0, table);
});

test("an inspector gets no state and no recorded crop at all", async () => {
  const me = await login("inspector.one");
  const { parcels } = await me.everything("/parcels");
  assert.equal(parcels.length, 5);
  assert.ok(parcels.every((p) => p.crop === null && p.states.length === 0 && p.clouds === false && p.name && p.nameEn));
  assert.deepEqual(await me.squares(parcel.canal), []);
  await assert.rejects(me.history(parcel.canal), Refused);
  assert.deepEqual(inDatabase(who["inspector.one"], "select 1 from public.owner_states()"), []);
});

test("an owner gets the current state in words and one of two levels, nothing else", async () => {
  const me = await login("owner.two");
  const { parcels } = await me.everything("/parcels");
  const canal = parcels.find((p) => p.id === parcel.canal);
  assert.deepEqual(Object.keys(canal.states[0]).sort(), ["cause", "level", "picture", "source", "state", "when"]);
  assert.equal(canal.states.length, 1);
  const [square] = (await me.everything(`/parcels/${parcel.canal}/squares`)).squares;
  assert.deepEqual(Object.keys(square).sort(), ["cause", "lat", "level", "lng", "now", "square", "x", "y"]);
  await assert.rejects(me.history(parcel.canal), Refused);
});

test("a moderator reads names, but no phone numbers, usernames or access lists", async () => {
  assert.deepEqual(inDatabase(who["moderator.one"], "select username from public.profiles"), [{ username: "moderator.one" }]);
  assert.ok(inDatabase(who["moderator.one"], "select 1 from public.assignments").length > 0);
  assert.deepEqual(inDatabase(who["moderator.one"], `select 1 from public.assignments where profile_id <> '${who["moderator.one"]}'`), []);
  const { owners } = await (await login("moderator.one")).everything(`/farms/${(await (await login("moderator.one")).farms())[0].id}/owners`);
  assert.ok(Array.isArray(owners) && owners.every((o) => o.name && !("phone" in o)));
});

test("a moderator reads only approved reports, and no requests", async () => {
  const me = await login("moderator.one");
  const reports = await me.reports();
  assert.ok(reports.length > 0 && reports.every((r) => r.review === "approved"));
  assert.ok((await me.photo(reports[0].photos[0])) > 0);
  const waiting = (await (await login("admin.one")).reports()).find((r) => !r.review);
  await assert.rejects(me.photo(waiting.photos[0]), Refused);
  assert.deepEqual(await me.requests(), []);
});

test("nobody but the admin changes access, people or lists, also not in the database", () => {
  const give = `insert into public.assignments (profile_id, farm_id, parcel_id, assigned_by) select '${who["owner.new"]}', farm_id, id, private.person() from public.parcels where id = '${parcel.canal}'`;
  // How many rows a change would touch with this person's rights, or "refused". Nothing is kept.
  const rights = (person, change) => {
    try {
      const out = sql(`begin; set local role person; select set_config('app.person', '${who[person]}', true) is null; with x as (${change} returning 1) select '@@' || count(*) from x; rollback;`);
      return Number(out.split("@@")[1]);
    } catch (e) {
      if (/permission denied|row-level security/.test(e.stderr)) return "refused";
      throw e;
    }
  };
  for (const person of ["moderator.one", "owner.one", "inspector.one"]) {
    assert.equal(rights(person, give), "refused", person);
    for (const change of ["delete from public.assignments where true", "delete from public.profiles where true", "delete from public.farms where true", "update public.crops set name_en = 'x' where true", "delete from public.report_requests where true"])
      assert.ok(["refused", 0].includes(rights(person, change)), `${person}: ${change} touched ${rights(person, change)}`);
  }
});

test("only active people read the lists", async () => {
  assert.deepEqual((await (await login("owner.off")).everything("/lists")).crops, []);
  assert.ok((await (await login("owner.new")).everything("/lists")).crops.length > 5);
});
