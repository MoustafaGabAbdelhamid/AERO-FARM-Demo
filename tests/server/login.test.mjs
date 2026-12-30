// The login of the new backend. (Today's server has its own rules, so these tests skip it.)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { running } from "../lib/copy.mjs";
import { SETTINGS, sql } from "../lib/copy-ours.mjs";
import { login, PASSWORD, Refused } from "../lib/server.mjs";

const copy = running();
const ours = { skip: copy.kind !== "ours" && "only for the new backend" };
const post = (path, body, headers = {}) =>
  fetch(`${copy.url}/v1${path}`, { method: "POST", headers: { "content-type": "application/json", "x-aerofarm-version": "tests", ...headers }, body: JSON.stringify(body) });
const DAY = 86_400_000;

test("the browser gets a cookie that scripts can't read, and never the key", ours, async () => {
  const r = await post("/login", { username: "owner.one", password: PASSWORD });
  const answer = await r.json();
  assert.equal(answer.key, undefined);
  assert.equal(answer.person.role, "farm_owner");
  const [cookie] = r.headers.getSetCookie();
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.ok(Math.abs(Number(cookie.match(/Max-Age=(\d+)/i)[1]) * 1000 - 90 * DAY) < DAY, cookie);
  const mine = { cookie: cookie.split(";")[0] };
  assert.equal((await (await fetch(`${copy.url}/v1/me`, { headers: mine })).json()).person.username, "owner.one");
  // Another website can make the browser send the cookie, but not our header.
  assert.equal((await fetch(`${copy.url}/v1/me`, { method: "PATCH", headers: { ...mine, "content-type": "text/plain" }, body: '{"language":"en"}' })).status, 400);
  // Logged out: the same cookie is worth nothing.
  await post("/logout", {}, mine);
  assert.equal((await fetch(`${copy.url}/v1/me`, { headers: mine })).status, 401);
});

test("a login lasts 90 days and is renewed with use", ours, async () => {
  const me = await login("moderator.one");
  const ends = () => Date.parse(sql(`select max("expiresAt") at time zone 'UTC' from login.session where "userId" = '${me.id}'`).trim().replace(" ", "T") + "Z");
  assert.ok(Math.abs(ends() - Date.now() - 90 * DAY) < 60_000);
  sql(`update login.session set "expiresAt" = now() + interval '30 days', "updatedAt" = now() - interval '60 days' where "userId" = '${me.id}'`);
  await me.me();
  assert.ok(Math.abs(ends() - Date.now() - 90 * DAY) < 60_000, "used after 60 days: 90 days again");
  sql(`update login.session set "expiresAt" = now() - interval '1 minute' where "userId" = '${me.id}'`);
  await assert.rejects(me.parcels(), Refused);
});

test("guessing a password is stopped, for that person only, and the right one works again later", ours, async () => {
  for (let i = 0; i < 8; i++) assert.equal((await post("/login", { username: "moderator.two", password: `guess ${i}` })).status, 401);
  const r = await post("/login", { username: "moderator.two", password: PASSWORD });
  assert.deepEqual([r.status, (await r.json()).error], [429, "too_many_tries"]);
  await login("moderator.one");
  sql("update login.wrong_tries set at = at - interval '16 minutes'");
  await login("moderator.two");
});

test("a wrong password and an unknown name get the same answer", ours, async () => {
  const answers = [];
  for (const username of ["owner.two", "no.such.name"]) {
    const r = await post("/login", { username, password: "wrong" });
    answers.push([r.status, await r.text()]);
  }
  assert.deepEqual(answers[0], answers[1]);
});

test("only a command on the server makes an admin or changes an admin's password", ours, async () => {
  const admin = await login("admin.one");
  await assert.rejects(admin.newPassword(admin.id), Refused);
  const command = (...args) => spawnSync(process.execPath, ["src/admin.ts", ...args], { cwd: fileURLToPath(new URL("../../server/", import.meta.url)), env: { ...process.env, ...SETTINGS }, encoding: "utf8" });
  const name = `admin.${Math.random().toString(36).slice(2, 7)}`;
  const first = command("make", name, "Second Admin").stdout.match(/Password: (\S+)/)[1];
  assert.equal((await (await login(name, first)).me()).role, "admin");
  const second = command("password", name).stdout.match(/Password: (\S+)/)[1];
  await assert.rejects(login(name, first), Refused);
  await login(name, second);
  assert.notEqual(command("password", "owner.one").status, 0);
  // Tidy up: other tests count on one admin.
  sql(`delete from login."user" where username = '${name}'`);
});

test("strange input gets a clear no, never a crash", ours, async () => {
  const me = await login("owner.one");
  assert.ok(me);
  for (const body of ["", "[]", "null", '{"username":1,"password":2}', `{"username":"${"x".repeat(5000)}","password":"x"}`]) {
    const r = await fetch(`${copy.url}/v1/login`, { method: "POST", headers: { "x-aerofarm-version": "tests" }, body });
    assert.equal(r.status, 400, body.slice(0, 40));
  }
  await assert.rejects(me.squares("not-an-id"), /bad_request/);
  await assert.rejects(me.photo("..%2f..%2fetc/passwd"), Refused);
});
