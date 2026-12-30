// The admin's work. Nobody else gets past the first check, and the database checks it again.
import { Hono } from "hono";
import { randomUUID } from "node:crypto";

import { as, owner } from "./db.ts";
import { removeFiles, saveFile } from "./files.ts";
import { bodyOf, changed, id, no, type App } from "./http.ts";
import { makePerson, newPassword, setPassword, USERNAME } from "./login.ts";

export const admin = new Hono<App>();

admin.use(async (c, next) => {
  const [is] = await as(c.var.person, (ask) => ask("select private.is_admin() as admin"));
  if (!is?.admin) no(403, "not_allowed");
  await next();
});

/** The English spelling of a name: given or not, and what. Empty brings back the app's own. */
const english = (b: Awaited<ReturnType<typeof bodyOf>>): [boolean, string | null] => (b.has("nameEn") ? [true, b.textOrNull("nameEn", 120)?.trim() || null] : [false, null]);

// ---- People -------------------------------------------------------------------------------------------

const ROLES = ["moderator", "farm_owner", "inspector"]; // the app never makes admins

admin.post("/people", async (c) => {
  const b = await bodyOf(c);
  const fullName = b.text("fullName", 80).trim();
  const role = b.text("role", 20);
  const username = b.text("username", 30).trim().toLowerCase();
  if (fullName.length < 2) no(400, "bad_name");
  if (!ROLES.includes(role)) no(400, "bad_role");
  if (!USERNAME.test(username)) no(400, "bad_username");
  const password = newPassword();
  const person = await makePerson({ fullName, role, username, phone: b.textOrNull("phone", 20)?.trim() || null }, password);
  return c.json({ profileId: person, username, password }, 201); // shown once, never kept
});

/** Not an admin: the one admin's password is changed only by a command on the server. */
async function somebody(person: string, me: string) {
  const [p] = await owner("select id, role, username from public.profiles where id = $1", [person]);
  if (!p) no(404, "not_found");
  if (p.role === "admin" || p.id === me) no(403, "not_allowed");
  return p;
}

admin.patch("/people/:id", async (c) => {
  const b = await bodyOf(c);
  const person = id(c.req.param("id"));
  const active = b.has("active") ? b.yes("active") : null;
  if (active === false) await somebody(person, c.var.person);
  changed(
    await as(c.var.person, (ask) =>
      ask(
        `update public.profiles set full_name = coalesce($2, full_name), phone = case when $3 then $4 else phone end, is_active = coalesce($5, is_active),
                name_en = case when $6 then $7 else name_en end
         where id = $1 returning id`,
        [person, b.has("fullName") ? b.text("fullName", 80).trim() : null, b.has("phone"), b.has("phone") ? b.textOrNull("phone", 20)?.trim() || null : null, active, ...english(b)],
      ),
    ),
  );
  return c.body(null, 204);
});

admin.post("/people/:id/password", async (c) => {
  const p = await somebody(id(c.req.param("id")), c.var.person);
  const password = newPassword();
  await setPassword(p.id, password);
  return c.json({ profileId: p.id, username: p.username, password });
});

admin.delete("/people/:id", async (c) => {
  const p = await somebody(id(c.req.param("id")), c.var.person);
  // Someone who sent reports has history: keep it, and switch them off instead.
  const [has] = await owner("select 1 as one from public.inspections where inspector_id = $1 limit 1", [p.id]);
  if (has) no(409, "has_history");
  await owner('delete from login."user" where id = $1', [p.id]); // the profile, access and alerts go with it
  return c.body(null, 204);
});

admin.post("/people/:id/access", async (c) => {
  const b = await bodyOf(c);
  const parcels = b.raw("parcels") === null ? null : b.list("parcels").map(id);
  const rows = await as(c.var.person, (ask) =>
    ask(
      `insert into public.assignments (profile_id, farm_id, parcel_id, assigned_by)
       select $1, $2, p, private.person() from unnest($3::uuid[]) p returning id`,
      [id(c.req.param("id")), b.id("farm"), parcels ?? [null]],
    ),
  );
  return c.json({ ids: rows.map((r) => r.id) }, 201);
});
admin.delete("/access/:id", async (c) => {
  changed(await as(c.var.person, (ask) => ask("delete from public.assignments where id = $1 returning id", [id(c.req.param("id"))])));
  return c.body(null, 204);
});

// ---- Farms ----------------------------------------------------------------------------------------------

/** A new farm: its parcels and their 10 m squares together, or nothing. The worker then gets its pictures. */
admin.post("/farms", async (c) => {
  const b = await bodyOf(c);
  const name = b.text("name", 80).trim();
  const kml = b.textOrNull("kml", 20_000_000);
  const path = `${Date.now()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "farm"}-${randomUUID().slice(0, 8)}.kml`;
  if (kml) await saveFile("kml", path, new TextEncoder().encode(kml), "application/vnd.google-earth.kml+xml", c.var.person);
  try {
    const farm = await as(c.var.person, async (ask) => {
      const [r] = await ask("select public.admin_import_farm($1::smallint, $2, $3, $4::jsonb) as made", [b.number("governorate"), name, kml ? path : null, JSON.stringify(b.list("parcels", 1000))]);
      const made = r!.made as { farm: string; parcels: string[] };
      for (const parcel of made.parcels) await ask("select public.admin_build_pixels($1)", [parcel]);
      await ask("select public.admin_get_pictures($1)", [made.farm]);
      return made.farm;
    });
    return c.json({ farm }, 201);
  } catch (e) {
    if (kml) await removeFiles("kml", [path]);
    throw e;
  }
});

admin.patch("/farms/:id", async (c) => {
  const b = await bodyOf(c);
  changed(
    await as(c.var.person, (ask) =>
      ask("update public.farms set name = coalesce($2, name), name_en = case when $3 then $4 else name_en end where id = $1 returning id", [id(c.req.param("id")), b.has("name") ? b.text("name", 80).trim() : null, ...english(b)]),
    ),
  );
  return c.body(null, 204);
});

admin.delete("/farms/:id", async (c) => {
  const farm = id(c.req.param("id"));
  const [kml] = await owner("select kml_path as path from public.farms where id = $1", [farm]);
  const photos = await owner("select ip.photo_path as path from public.inspection_photos ip join public.inspections i on i.id = ip.inspection_id join public.parcels p on p.id = i.parcel_id where p.farm_id = $1", [farm]);
  // In steps, so that a large farm doesn't lock everything for long.
  for (let step = 0; step < 10_000; step++) {
    const [r] = await as(c.var.person, (ask) => ask("select public.admin_delete_farm_step($1) as result", [farm]));
    if (r!.result === "done") break;
  }
  await removeFiles("photo", photos.map((p) => p.path));
  if (kml?.path) await removeFiles("kml", [kml.path]);
  return c.body(null, 204);
});

admin.get("/farms/:id/pictures", async (c) => {
  const [job] = await as(c.var.person, (ask) =>
    ask(`select state, weeks_total - cardinality(todo) as done, weeks_total as total, new_weeks as "newWeeks", finished_at as "finishedAt" from public.sat_jobs where farm_id = $1`, [id(c.req.param("id"))]),
  );
  return c.json({ job: job ?? null });
});
admin.post("/farms/:id/pictures", async (c) => {
  await as(c.var.person, (ask) => ask("select public.admin_get_pictures($1)", [id(c.req.param("id"))]));
  return c.body(null, 204);
});

admin.get("/parcels", async (c) =>
  c.json({
    parcels: await as(c.var.person, (ask) =>
      ask(`select p.id, p.farm_id as "farmId", p.name, p.name_en as "nameEn", c.name_en as "cropEn", p.crop_id as "cropId", coalesce(p.area_feddan, 0) as "areaFeddan"
           from public.parcels p left join public.crops c on c.id = p.crop_id order by p.name`),
    ),
  }),
);
admin.patch("/parcels/:id", async (c) => {
  const b = await bodyOf(c);
  changed(
    await as(c.var.person, (ask) =>
      ask("update public.parcels set name = coalesce($2, name), crop_id = case when $3 then $4::smallint else crop_id end, name_en = case when $5 then $6 else name_en end where id = $1 returning id", [
        id(c.req.param("id")),
        b.has("name") ? b.text("name", 80).trim() : null,
        b.has("crop"),
        b.has("crop") ? b.numberOrNull("crop") : null,
        ...english(b),
      ]),
    ),
  );
  return c.body(null, 204);
});

/** What the admin must know: a farm without its pictures, a missing backup, errors since yesterday. */
admin.get("/warnings", async (c) => {
  const farms = await owner(`select f.id, f.name, f.name_en as "nameEn" from public.sat_jobs j join public.farms f on f.id = j.farm_id where j.state = 'failed' order by f.name`);
  const [backup] = await owner("select max(made_at) as made, max(fetched_at) as kept, (select min(ran_at) from upkeep.done) as since from upkeep.backups");
  const [errors] = await owner("select count(*)::int as kinds, coalesce(sum(times), 0)::int as times from upkeep.errors where last_at > now() - interval '1 day'");
  const wanted = !!process.env.BACKUP_PASSWORD && Date.now() - Date.parse(backup!.since) > 2 * 86_400_000;
  return c.json({ warnings: { farmsWithoutPictures: farms, backup: { missing: wanted && !(Date.parse(backup!.made ?? 0) > Date.now() - 2 * 86_400_000), last: backup!.made, kept: backup!.kept }, errors } });
});

/** The errors themselves, the newest first. */
admin.get("/errors", async (c) =>
  c.json({ errors: await owner(`select source, version, what, place, times, first_at as "firstAt", last_at as "lastAt" from upkeep.errors order by last_at desc limit 200`) }),
);

// ---- Requests and reports ----------------------------------------------------------------------------------

admin.post("/requests", async (c) => {
  const b = await bodyOf(c);
  const [r] = await as(c.var.person, (ask) => ask("select public.admin_request_reports($1, $2::jsonb) as made", [b.id("inspector"), JSON.stringify(b.list("squares", 500))]));
  return c.json({ made: r!.made }, 201);
});
/** Nothing sent yet: the request goes. */
admin.post("/requests/:id/cancel", async (c) => {
  await as(c.var.person, (ask) => ask("select public.admin_cancel_request($1)", [id(c.req.param("id"))]));
  return c.body(null, 204);
});
/** The request with its reports and their photos. */
admin.delete("/requests/:id", async (c) => {
  const [r] = await as(c.var.person, (ask) => ask("select public.admin_delete_request($1) as photos", [id(c.req.param("id"))]));
  await removeFiles("photo", (r!.photos as string[] | null) ?? []);
  return c.body(null, 204);
});
admin.post("/reports/:id/review", async (c) => {
  const b = await bodyOf(c);
  await as(c.var.person, (ask) => ask("select public.admin_review_report($1, $2, $3)", [id(c.req.param("id")), b.yes("approve"), b.textOrNull("reason", 300)]));
  return c.body(null, 204);
});
/** A report from before requests existed. */
admin.delete("/reports/:id", async (c) => {
  const report = id(c.req.param("id"));
  const photos = await owner("select photo_path as path from public.inspection_photos where inspection_id = $1", [report]);
  changed(await as(c.var.person, (ask) => ask("delete from public.inspections where id = $1 returning id", [report])));
  await removeFiles("photo", photos.map((p) => p.path));
  return c.body(null, 204);
});

// ---- Sensor boxes --------------------------------------------------------------------------------------------

admin.post("/sensors", async (c) => {
  const b = await bodyOf(c);
  const [r] = await as(c.var.person, (ask) => ask(`select device_id as id, device_key as key from public.admin_create_device($1, $2)`, [b.id("parcel"), b.text("name", 60).trim()]));
  return c.json(r!, 201);
});
admin.post("/sensors/:id/key", async (c) => {
  const [r] = await as(c.var.person, (ask) => ask("select public.admin_new_device_key($1) as key", [id(c.req.param("id"))]));
  return c.json({ key: r!.key });
});
admin.patch("/sensors/:id", async (c) => {
  const b = await bodyOf(c);
  changed(
    await as(c.var.person, (ask) =>
      ask("update public.devices set name = coalesce($2, name), is_active = coalesce($3, is_active), name_en = case when $4 then $5 else name_en end where id = $1 returning id", [
        id(c.req.param("id")),
        b.has("name") ? b.text("name", 60).trim() : null,
        b.has("active") ? b.yes("active") : null,
        ...english(b),
      ]),
    ),
  );
  return c.body(null, 204);
});
admin.delete("/sensors/:id", async (c) => {
  changed(await as(c.var.person, (ask) => ask("delete from public.devices where id = $1 returning id", [id(c.req.param("id"))])));
  return c.body(null, 204);
});
