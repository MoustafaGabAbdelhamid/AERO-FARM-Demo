// The admin's work. Nobody else gets past the first check, and the database checks it again.
import { Hono } from "hono";
import { randomUUID } from "node:crypto";

import { as, owner, together, type Ask } from "./db.ts";
import { readKml, removeFiles, saveFile } from "./files.ts";
import { Changed, bodyOf, changed, id, no, type App } from "./http.ts";
import { makePerson, newPassword, setPassword, USERNAME } from "./login.ts";

export const admin = new Hono<App>();

admin.use(async (c, next) => {
  const [is] = await as(c.var.person, (ask) => ask("select private.is_admin() as admin"));
  if (!is?.admin) no(403, "not_allowed");
  await next();
});

type About = { farm?: string | null; parcel?: string | null; person?: string | null; details?: Record<string, unknown> };
/** Remembers who did what. Never a password or a key. */
const log = (ask: Ask, who: string, what: string, { farm = null, parcel = null, person = null, details = {} }: About = {}) =>
  ask("insert into public.activity (who, what, farm_id, parcel_id, person_id, details) values ($1, $2, coalesce($3, (select farm_id from public.parcels where id = $4)), $4, $5, $6::jsonb)", [who, what, farm, parcel, person, JSON.stringify(details)]);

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
  await log(owner, c.var.person, "person_added", { person, details: { role } });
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
  if (active !== null) await somebody(person, c.var.person);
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
  await log(owner, c.var.person, active === false ? "person_off" : active ? "person_on" : "person_changed", { person });
  return c.body(null, 204);
});

admin.post("/people/:id/password", async (c) => {
  const p = await somebody(id(c.req.param("id")), c.var.person);
  const password = newPassword();
  await setPassword(p.id, password, true); // they choose their own at the next login
  await log(owner, c.var.person, "password_made", { person: p.id });
  return c.json({ profileId: p.id, username: p.username, password });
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
  await log(owner, c.var.person, "access_given", { person: id(c.req.param("id")), farm: b.id("farm"), details: parcels ? { parcels: parcels.length } : { wholeFarm: true } });
  return c.json({ ids: rows.map((r) => r.id) }, 201);
});
/** The open requests that an inspector would lose with this access, and who else could take them. */
const OPEN_THERE = `select r.id from public.report_requests r join public.parcels p on p.id = r.parcel_id join public.assignments a on a.id = $1
  where r.inspector_id = a.profile_id and p.farm_id = a.farm_id and (a.parcel_id is null or a.parcel_id = p.id) and r.status in ('waiting', 'rejected')
    and not exists (select 1 from public.assignments o where o.id <> a.id and o.profile_id = a.profile_id and o.farm_id = p.farm_id and (o.parcel_id is null or o.parcel_id = p.id))`;
admin.get("/access/:id/requests", async (c) => {
  const access = id(c.req.param("id"));
  const open = await owner(OPEN_THERE, [access]);
  const others = await owner(
    `select pr.id, pr.full_name as "fullName", pr.name_en as "nameEn" from public.profiles pr
     where pr.role = 'inspector' and pr.is_active and pr.id <> (select profile_id from public.assignments where id = $1)
       and not exists (select 1 from public.report_requests r where r.id = any($2) and not private.person_can_see_parcel(pr.id, r.parcel_id))
     order by pr.full_name`,
    [access, open.map((r) => r.id)],
  );
  return c.json({ open: open.length, others: open.length > 0 ? others : [] });
});
/** requests: "cancel", or the inspector who takes them. Needed when there are open ones. */
admin.delete("/access/:id", async (c) => {
  const access = id(c.req.param("id"));
  const b = await bodyOf(c);
  await together(async (ask) => {
    const [was] = await ask("select profile_id, farm_id, parcel_id from public.assignments where id = $1", [access]);
    if (!was) no(404, "not_found");
    const open = (await ask(OPEN_THERE, [access])).map((r) => r.id as string);
    if (open.length > 0) {
      if (!b.has("requests")) no(409, "open_requests");
      if (b.raw("requests") === "cancel") await cancel(ask, c.var.person, open);
      else {
        const to = b.id("requests");
        const [can] = await ask("select bool_and(private.person_can_see_parcel($1, parcel_id)) as can from public.report_requests where id = any($2)", [to, open]);
        if (!can?.can) no(400, "no_access");
        // The new inspector starts fresh. A square that is already asked from them isn't asked twice.
        await ask("update public.report_requests r set status = 'cancelled', closed_at = now(), closed_by = $1 where id = any($2)", [c.var.person, open]);
        await ask(
          `insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by, pixel_x, pixel_y)
           select parcel_id, $1, photos_needed, $2, pixel_x, pixel_y from public.report_requests where id = any($3) on conflict do nothing`,
          [to, c.var.person, open],
        );
        await log(ask, c.var.person, "requests_moved", { person: to, farm: was.farm_id, details: { count: open.length } });
      }
    }
    await ask("delete from public.assignments where id = $1", [access]);
    await log(ask, c.var.person, "access_taken", { person: was.profile_id, farm: was.farm_id, parcel: was.parcel_id });
  });
  return c.body(null, 204);
});

async function cancel(ask: Ask, who: string, requests: string[]) {
  const done = await ask("update public.report_requests set status = 'cancelled', closed_at = now(), closed_by = $1 where id = any($2) and status in ('waiting', 'rejected') returning id, parcel_id, inspector_id", [who, requests]);
  for (const r of done) await log(ask, who, "request_cancelled", { parcel: r.parcel_id, person: r.inspector_id });
  return done.length;
}

// ---- Farms ----------------------------------------------------------------------------------------------

/** Saves the farm, its parcels and their 10 m squares. Throws with the names of shapes that can't hold a square. */
async function addFarm(ask: Ask, governorate: number, name: string, kml: string | null, parcels: unknown[]): Promise<{ farm: string; tooSmall: string[] }> {
  if (parcels.length > 300) no(400, "too_many_parcels");
  const [r] = await ask("select public.admin_import_farm($1::smallint, $2, $3, $4::jsonb) as made", [governorate, name, kml, JSON.stringify(parcels)]);
  const made = r!.made as { farm: string; parcels: string[] };
  for (const parcel of made.parcels) await ask("select public.admin_build_pixels($1)", [parcel]);
  const small = await ask("select name from public.parcels p where farm_id = $1 and not exists (select 1 from public.parcel_pixels x where x.parcel_id = p.id) order by name", [made.farm]);
  return { farm: made.farm, tooSmall: small.map((p) => p.name) };
}

/** Before saving: which shapes of the file can't be used? Nothing is kept. */
admin.post("/farms/check", async (c) => {
  const b = await bodyOf(c);
  class Enough extends Error {
    readonly tooSmall: string[];
    constructor(tooSmall: string[]) {
      super("enough");
      this.tooSmall = tooSmall;
    }
  }
  const [any] = await owner("select id from public.governorates limit 1");
  try {
    await as(c.var.person, async (ask) => {
      throw new Enough((await addFarm(ask, any!.id, `check ${randomUUID()}`, null, b.list("parcels", 1000))).tooSmall);
    });
  } catch (e) {
    if (e instanceof Enough) return c.json({ tooSmall: e.tooSmall });
    throw e;
  }
  return c.json({ tooSmall: [] });
});

/** A new farm, completely or not at all. The worker then gets its pictures. */
admin.post("/farms", async (c) => {
  const b = await bodyOf(c);
  const name = b.text("name", 80).trim();
  const kml = b.textOrNull("kml", 20_000_000);
  const path = `${Date.now()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "farm"}-${randomUUID().slice(0, 8)}.kml`;
  if (kml) await saveFile("kml", path, new TextEncoder().encode(kml), "application/vnd.google-earth.kml+xml", c.var.person);
  try {
    const farm = await as(c.var.person, async (ask) => {
      const made = await addFarm(ask, b.number("governorate"), name, kml ? path : null, b.list("parcels", 1000));
      if (made.tooSmall.length > 0) no(400, "too_small");
      await ask("select public.admin_get_pictures($1)", [made.farm]);
      return made.farm;
    });
    await log(owner, c.var.person, "farm_added", { farm });
    return c.json({ farm }, 201);
  } catch (e) {
    if (kml) await removeFiles("kml", [path]);
    throw e;
  }
});

admin.patch("/farms/:id", async (c) => {
  const b = await bodyOf(c);
  const farm = id(c.req.param("id"));
  const seen = seenOf(b);
  const [was] = await owner("select name from public.farms where id = $1", [farm]);
  if (was && b.has("name") && "name" in seen && was.name !== seen.name && was.name !== b.text("name", 80).trim()) throw new Changed(await lastChange(owner, was.name, ["farm_renamed"], { farm }));
  changed(
    await as(c.var.person, (ask) =>
      ask("update public.farms set name = coalesce($2, name), name_en = case when $3 then $4 else name_en end where id = $1 returning id", [farm, b.has("name") ? b.text("name", 80).trim() : null, ...english(b)]),
    ),
  );
  await log(owner, c.var.person, "farm_renamed", { farm });
  return c.body(null, 204);
});

/** What archiving would mean, to tell it before. */
admin.get("/farms/:id/archive", async (c) => {
  const [r] = await owner(
    `select (select count(distinct a.profile_id)::int from public.assignments a join public.profiles p on p.id = a.profile_id and p.is_active where a.farm_id = f.id) as people,
            (select count(*)::int from public.inspections i join public.parcels p on p.id = i.parcel_id where p.farm_id = f.id) as reports,
            (select count(*)::int from public.report_requests r join public.parcels p on p.id = r.parcel_id where p.farm_id = f.id and r.status in ('waiting', 'rejected')) as "openRequests",
            f.archived_at as "archivedAt", exists (select 1 from public.farms o where o.id <> f.id and o.governorate_id = f.governorate_id and o.name = f.name and o.archived_at is null) as "nameTaken"
     from public.farms f where f.id = $1`,
    [id(c.req.param("id"))],
  );
  return r ? c.json(r) : no(404, "not_found");
});
/** Nobody but the admin sees the farm any more. Everything on it is kept. */
admin.post("/farms/:id/archive", async (c) => {
  const farm = id(c.req.param("id"));
  await together(async (ask) => {
    changed(await ask("update public.farms set archived_at = now() where id = $1 and archived_at is null returning id", [farm]));
    const open = await ask("select r.id from public.report_requests r join public.parcels p on p.id = r.parcel_id where p.farm_id = $1", [farm]);
    await cancel(ask, c.var.person, open.map((r) => r.id));
    await ask("update public.sat_jobs set state = 'done', todo = '{}', busy_until = null where farm_id = $1", [farm]);
    await log(ask, c.var.person, "farm_archived", { farm });
  });
  return c.body(null, 204);
});
/** Back, with the same access as before. If its name is used by now, it needs another one. */
admin.post("/farms/:id/restore", async (c) => {
  const farm = id(c.req.param("id"));
  const b = await bodyOf(c);
  await together(async (ask) => {
    changed(await ask("update public.farms set archived_at = null, name = coalesce($2, name), name_en = case when $2::text is null then name_en end where id = $1 and archived_at is not null returning id", [farm, b.textOrNull("name", 80)?.trim() || null]));
    await ask("insert into public.sat_jobs as j (farm_id) values ($1) on conflict (farm_id) do update set state = 'waiting', tries = 0, busy_until = null, asked_at = now()", [farm]);
    await ask("select private.follow_alerts(array(select id from public.parcels where farm_id = $1))", [farm]);
    await log(ask, c.var.person, "farm_restored", { farm });
  });
  return c.body(null, 204);
});

/** Everybody who can see the farm. parcels null = the whole farm. */
admin.get("/farms/:id/people", async (c) =>
  c.json({ people: await as(c.var.person, (ask) => ask(`select person as id, name, name_en as "nameEn", role, parcels from public.farm_people($1)`, [id(c.req.param("id"))])) }),
);

/** The original file, as it was given. */
admin.get("/farms/:id/kml", async (c) => {
  const [f] = await owner("select kml_path as path from public.farms where id = $1", [id(c.req.param("id"))]);
  const bytes = f?.path ? await readKml(f.path) : null;
  if (!bytes) no(404, "not_found");
  c.header("content-type", "application/vnd.google-earth.kml+xml");
  c.header("content-disposition", 'attachment; filename="farm.kml"');
  return c.body(bytes);
});

/** Why has a parcel no result? */
admin.get("/farms/:id/problems", async (c) => {
  const farm = id(c.req.param("id"));
  const parcels = await owner(
    `select p.id, case when not exists (select 1 from public.parcel_pixels x where x.parcel_id = p.id) then 'too_small'
                       when exists (select 1 from public.parcel_status s where s.parcel_id = p.id) or exists (select 1 from public.cloudy_weeks w where w.farm_id = p.farm_id) then 'clouds'
                       else 'waiting' end as why
     from public.parcels p where p.farm_id = $1 and not exists (select 1 from private.current_weeks c where c.parcel_id = p.id) order by p.name`,
    [farm],
  );
  const [job] = await owner("select state in ('waiting', 'reading') and greatest(asked_at, coalesce(busy_until, asked_at)) < now() - interval '10 minutes' as silent from public.sat_jobs where farm_id = $1", [farm]);
  return c.json({ parcels, silent: job?.silent ?? false });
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
           from public.parcels p join public.farms f on f.id = p.farm_id and f.archived_at is null left join public.crops c on c.id = p.crop_id order by p.name`),
    ),
  }),
);
/** What the person saw before the change, when it was made without internet. */
const seenOf = (b: Awaited<ReturnType<typeof bodyOf>>) => (b.has("seen") ? ((b.raw("seen") ?? {}) as Record<string, unknown>) : {});
/** The value that somebody else saved in the meantime, with who and when. */
async function lastChange(ask: Ask, value: unknown, what: string[], { parcel = null, farm = null }: { parcel?: string | null; farm?: string | null }) {
  const [by] = await ask(
    `select p.full_name as by, p.name_en as "byEn", a.at from public.activity a left join public.profiles p on p.id = a.who
     where a.what = any($1) and ($2::uuid is null or a.parcel_id = $2) and ($3::uuid is null or a.farm_id = $3) order by a.id desc limit 1`,
    [what, parcel, farm],
  );
  return { value, by: by?.by ?? null, byEn: by?.byEn ?? null, at: by?.at ?? null };
}

/** Name and crop. A corrected crop changes the newest result at once ("now"), or from the next picture on ("next"). */
admin.patch("/parcels/:id", async (c) => {
  const b = await bodyOf(c);
  const parcel = id(c.req.param("id"));
  const result = await together(async (ask) => {
    const [was] = await ask("select crop_id, name from public.parcels where id = $1 for update", [parcel]);
    if (!was) no(404, "not_found");
    const seen = seenOf(b);
    if (b.has("crop") && "crop" in seen && was.crop_id !== seen.crop && was.crop_id !== b.numberOrNull("crop")) throw new Changed(await lastChange(ask, was.crop_id, ["crop_changed", "crop_undone"], { parcel }));
    if (b.has("name") && "name" in seen && was.name !== seen.name && was.name !== b.text("name", 80).trim()) throw new Changed(await lastChange(ask, was.name, ["parcel_renamed"], { parcel }));
    if (b.has("name") || b.has("nameEn")) {
      await ask("update public.parcels set name = coalesce($2, name), name_en = case when $3 then $4 else name_en end where id = $1", [parcel, b.has("name") ? b.text("name", 80).trim() : null, ...english(b)]);
      await log(ask, c.var.person, "parcel_renamed", { parcel });
    }
    if (!b.has("crop") || b.numberOrNull("crop") === was.crop_id) return null;
    return changeCrop(ask, c.var.person, parcel, b.numberOrNull("crop"), null);
  });
  return c.json({ result });
});

async function changeCrop(ask: Ask, who: string, parcel: string, crop: number | null, report: string | null): Promise<"now" | "next"> {
  const [was] = await ask("select crop_id from public.parcels where id = $1", [parcel]);
  const [r] = await ask("select private.change_crop($1, $2::smallint, $3, $4) as now", [parcel, crop, report, who]);
  await log(ask, who, "crop_changed", { parcel, details: { from: was!.crop_id, to: crop, ...(report ? { report } : {}) } });
  return r!.now ? "now" : "next";
}

/** What a new border (or, without ?parcel, a new parcel) would mean, before it is saved. */
admin.post("/farms/:id/border-check", async (c) => {
  const b = await bodyOf(c);
  const [r] = await owner("select private.border_check($1, $2, $3::json) as check", [id(c.req.param("id")), b.has("parcel") ? b.id("parcel") : null, JSON.stringify(b.raw("geometry"))]);
  return c.json(r!.check as object);
});
admin.post("/farms/:id/parcels", async (c) => {
  const b = await bodyOf(c);
  const farm = id(c.req.param("id"));
  const parcel = await together(async (ask) => {
    const [r] = await ask("select private.add_parcel($1, $2, $3::smallint, $4::json) as id", [farm, b.text("name", 80).trim(), b.numberOrNull("crop"), JSON.stringify(b.raw("geometry"))]);
    await ask("select private.read_again($1)", [farm]);
    await log(ask, c.var.person, "parcel_added", { parcel: r!.id });
    return r!.id as string;
  });
  return c.json({ id: parcel }, 201);
});
/** Access, crop, reports and the states of earlier weeks stay. */
admin.put("/parcels/:id/border", async (c) => {
  const b = await bodyOf(c);
  const parcel = id(c.req.param("id"));
  const cancelled = await together(async (ask) => {
    const [p] = await ask("select farm_id from public.parcels where id = $1", [parcel]);
    if (!p) no(404, "not_found");
    const [r] = await ask("select private.change_border($1, $2::json, $3) as gone", [parcel, JSON.stringify(b.raw("geometry")), c.var.person]);
    await ask("select private.read_again($1)", [p.farm_id]);
    await log(ask, c.var.person, "border_changed", { parcel });
    return r!.gone as number;
  });
  return c.json({ cancelled });
});

/** The inspectors who may go to this parcel. */
admin.get("/parcels/:id/inspectors", async (c) =>
  c.json({
    inspectors: await owner(`select id, full_name as "fullName", name_en as "nameEn" from public.profiles where role = 'inspector' and is_active and private.person_can_see_parcel(id, $1) order by full_name`, [id(c.req.param("id"))]),
  }),
);

/** After approving a report: its crop becomes the parcel's, if the admin wants that. */
admin.post("/reports/:id/crop", async (c) => {
  const report = id(c.req.param("id"));
  const crop = (await bodyOf(c)).numberOrNull("crop");
  const result = await together(async (ask) => {
    const [r] = await ask("select parcel_id, crop_id, second_crop_id from public.inspections where id = $1 and review = 'approved'", [report]);
    if (!r) no(404, "not_found");
    if (crop !== r.crop_id && (crop === null || crop !== r.second_crop_id)) no(400, "not_in_report");
    return changeCrop(ask, c.var.person, r.parcel_id, crop, report);
  });
  return c.json({ result });
});
/** The crop update of a report, and whether it can still be undone: only while it is the parcel's latest change. */
admin.get("/reports/:id/crop", async (c) => {
  const [change] = await owner(
    `select x.id, x.from_crop as "from", x.to_crop as "to", x.made_at as "madeAt", p.full_name as "madeBy", p.name_en as "madeByEn",
            x.id = (select id from public.crop_changes l where l.parcel_id = x.parcel_id and l.undone_at is null order by made_at desc limit 1) as "canUndo"
     from public.crop_changes x left join public.profiles p on p.id = x.made_by where x.report_id = $1 and x.undone_at is null order by x.made_at desc limit 1`,
    [id(c.req.param("id"))],
  );
  return c.json({ change: change ?? null });
});
admin.post("/crop-changes/:id/undo", async (c) => {
  const change = id(c.req.param("id"));
  const result = await together(async (ask) => {
    const [x] = await ask("select * from public.crop_changes where id = $1 and undone_at is null", [change]);
    if (!x) no(404, "not_found");
    const [latest] = await ask("select id from public.crop_changes where parcel_id = $1 and undone_at is null order by made_at desc limit 1", [x.parcel_id]);
    if (latest!.id !== change) no(409, "not_the_latest");
    await ask("update public.crop_changes set undone_at = now(), undone_by = $2 where id = $1", [change, c.var.person]);
    await ask("update public.parcels set crop_id = $2 where id = $1", [x.parcel_id, x.from_crop]);
    const [r] = await ask("select private.work_out_again($1) as now", [x.parcel_id]);
    await log(ask, c.var.person, "crop_undone", { parcel: x.parcel_id, details: { from: x.to_crop, to: x.from_crop } });
    return r!.now ? "now" : "next";
  });
  return c.json({ result });
});

/** Who did what, the newest first. */
admin.get("/activity", async (c) => {
  const [farm, person] = [c.req.query("farm"), c.req.query("person")];
  return c.json({
    activity: await as(c.var.person, (ask) =>
      ask(
        `select a.id, a.at, a.what, a.details, w.full_name as "who", w.name_en as "whoEn", a.who as "whoId", f.name as "farm", f.name_en as "farmEn", pa.name as "parcel", pa.name_en as "parcelEn",
                pe.full_name as "person", pe.name_en as "personEn"
         from public.activity a left join public.profiles w on w.id = a.who left join public.farms f on f.id = a.farm_id left join public.parcels pa on pa.id = a.parcel_id left join public.profiles pe on pe.id = a.person_id
         where ($1::uuid is null or a.farm_id = $1) and ($2::uuid is null or a.who = $2 or a.person_id = $2) order by a.id desc limit 300`,
        [farm ? id(farm) : null, person ? id(person) : null],
      ),
    ),
  });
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

/** A visit starts only from a moderator's suggestion. Older apps, and changes they still hold, get this answer. */
admin.post("/requests", () => no(403, "not_allowed"));
/** The inspector sees "Cancelled by the Admin"; the request stays in the list. */
admin.post("/requests/:id/cancel", async (c) => {
  if ((await together((ask) => cancel(ask, c.var.person, [id(c.req.param("id"))]))) === 0) no(400, "cannot_cancel");
  return c.body(null, 204);
});
/** Who else could go: switched on, and able to see the parcel. Only while the request is open. */
admin.get("/requests/:id/inspectors", async (c) =>
  c.json({
    inspectors: await owner(
      `select pr.id, pr.full_name as "fullName", pr.name_en as "nameEn",
              (select count(*)::int from public.report_requests o where o.inspector_id = pr.id and o.status in ('waiting', 'rejected')) as open
       from public.report_requests r join public.profiles pr on pr.role = 'inspector' and pr.is_active and pr.id <> r.inspector_id
       where r.id = $1 and r.status in ('waiting', 'rejected') and private.person_can_see_parcel(pr.id, r.parcel_id)
       order by pr.full_name`,
      [id(c.req.param("id"))],
    ),
  }),
);
/** The same visit for another inspector, in one step: the old request is cancelled and a new one made. */
admin.post("/requests/:id/inspector", async (c) => {
  const request = id(c.req.param("id"));
  const to = (await bodyOf(c)).id("inspector");
  const made = await together(async (ask) => {
    // Locked until this is done, so that two admins make one request.
    const [r] = await ask(
      `select r.parcel_id, r.inspector_id, p.farm_id from public.report_requests r join public.parcels p on p.id = r.parcel_id
       where r.id = $1 and r.status in ('waiting', 'rejected') for update of r`,
      [request],
    );
    if (!r || r.inspector_id === to) return no(400, "cannot_change");
    const [can] = await ask("select 1 from public.profiles where id = $1 and role = 'inspector' and is_active and private.person_can_see_parcel(id, $2)", [to, r.parcel_id]);
    if (!can) no(400, "no_access");
    await cancel(ask, c.var.person, [request]);
    // A square that is already asked from them isn't asked twice.
    const [row] = await ask(
      `insert into public.report_requests (parcel_id, inspector_id, photos_needed, requested_by, pixel_x, pixel_y)
       select parcel_id, $1, photos_needed, $2, pixel_x, pixel_y from public.report_requests where id = $3 on conflict do nothing returning id`,
      [to, c.var.person, request],
    );
    await log(ask, c.var.person, "requests_moved", { person: to, farm: r.farm_id as string, parcel: r.parcel_id as string, details: { count: 1 } });
    return (row?.id as string | undefined) ?? null;
  });
  return c.json({ id: made });
});
/** The number of photos, while nothing has been sent. */
admin.patch("/requests/:id", async (c) => {
  const photos = (await bodyOf(c)).number("photos");
  if (!Number.isInteger(photos) || photos < 1 || photos > 10) no(400, "bad_photo_count");
  const [r] = await owner("update public.report_requests set photos_needed = $2 where id = $1 and status = 'waiting' returning id", [id(c.req.param("id")), photos]);
  if (!r) no(400, "cannot_change");
  return c.body(null, 204);
});
admin.post("/reports/:id/review", async (c) => {
  const b = await bodyOf(c);
  const report = id(c.req.param("id"));
  const [was] = await owner(`select i.review as value, p.full_name as by, p.name_en as "byEn", i.reviewed_at as at from public.inspections i left join public.profiles p on p.id = i.reviewed_by where i.id = $1`, [report]);
  if (was?.value) throw new Changed({ value: was.value, by: was.by, byEn: was.byEn, at: was.at }); // the first decision counts
  await as(c.var.person, (ask) => ask("select public.admin_review_report($1, $2, $3)", [report, b.yes("approve"), b.textOrNull("reason", 300)]));
  const [r] = await owner("select parcel_id, inspector_id from public.inspections where id = $1", [report]);
  await log(owner, c.var.person, b.yes("approve") ? "report_approved" : "report_rejected", { parcel: r!.parcel_id, person: r!.inspector_id });
  return c.body(null, 204);
});

/** The crop health of a waiting suggestion's parcel: the only health an admin gets. Null once it is answered. */
admin.get("/suggestions/:id", async (c) => {
  const [r] = await as(c.var.person, (ask) => ask("select public.suggestion_health($1) as health", [id(c.req.param("id"))]));
  return c.json({ health: r!.health });
});

/** Accepting prepares a request: the admin chooses the inspector and the photos. Declining needs a reason. */
admin.post("/suggestions/:id", async (c) => {
  const b = await bodyOf(c);
  const suggestion = id(c.req.param("id"));
  const accept = b.yes("accept");
  const answer = b.textOrNull("answer", 300)?.trim() || null;
  if (!accept && !answer) no(400, "reason_needed");
  let made = 0;
  if (accept) {
    const [r] = await as(c.var.person, (ask) => ask("select public.admin_accept_suggestion($1, $2, $3, $4) as made", [suggestion, b.id("inspector"), b.number("photos"), answer]));
    if (r!.made === null) no(409, "already_answered");
    made = r!.made;
  } else {
    const [declined] = await owner("update public.suggestions set state = 'declined', answer = $2, answered_by = $3, answered_at = now() where id = $1 and state = 'waiting' returning id", [suggestion, answer, c.var.person]);
    if (!declined) no(409, "already_answered");
  }
  const [done] = await owner("select parcel_id, made_by from public.suggestions where id = $1", [suggestion]);
  await log(owner, c.var.person, accept ? "suggestion_accepted" : "suggestion_declined", { parcel: done!.parcel_id, person: done!.made_by });
  return c.json({ made });
});

// ---- Sensor boxes --------------------------------------------------------------------------------------------

admin.post("/sensors", async (c) => {
  const b = await bodyOf(c);
  const [r] = await as(c.var.person, (ask) => ask(`select device_id as id, device_key as key from public.admin_create_device($1, $2)`, [b.id("parcel"), b.text("name", 60).trim()]));
  await log(owner, c.var.person, "sensor_added", { parcel: b.id("parcel"), details: { name: b.text("name", 60).trim() } });
  return c.json(r!, 201);
});
admin.post("/sensors/:id/key", async (c) => {
  const [r] = await as(c.var.person, (ask) => ask("select public.admin_new_device_key($1) as key", [id(c.req.param("id"))]));
  await sensorLog(c.var.person, "sensor_key", id(c.req.param("id")));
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
  await sensorLog(c.var.person, b.has("active") ? (b.yes("active") ? "sensor_on" : "sensor_off") : "sensor_renamed", id(c.req.param("id")));
  return c.body(null, 204);
});
async function sensorLog(who: string, what: string, sensor: string) {
  const [s] = await owner("select parcel_id, name from public.devices where id = $1", [sensor]);
  await log(owner, who, what, { parcel: s!.parcel_id, details: { name: s!.name } });
}
