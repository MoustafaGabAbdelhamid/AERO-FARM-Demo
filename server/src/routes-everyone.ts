// What owners, moderators and inspectors ask for. The database's access rules decide which rows they get.
import { Hono } from "hono";

import { as, owner, type Ask } from "./db.ts";
import { MAX_PHOTO, pictureType, readPhoto, saveFile } from "./files.ts";
import { bodyOf, changed, id, no, time, type App } from "./http.ts";
import { choosePassword } from "./login.ts";

export const everyone = new Hono<App>();

export const meOf = async (person: string) => {
  const [me] = await owner(
    `select id, full_name as "fullName", name_en as "nameEn", username, role, phone, language, is_active as "isActive", must_choose_password as "mustChoosePassword", seen_welcome as "seenWelcome" from public.profiles where id = $1`, // is switched off: the app says so
    [person],
  );
  return me ?? null;
};

/** Who this is, and when the last good backup was made: until then a phone keeps what it sent. */
everyone.get("/me", async (c) => {
  const [backup] = await owner("select max(made_at) as last from upkeep.backups");
  return c.json({ person: await meOf(c.var.person), backup: backup!.last });
});

/** What a person changes about themselves. Not their name, role or username: only the admin does. */
everyone.patch("/me", async (c) => {
  const b = await bodyOf(c);
  const language = b.has("language") ? b.text("language", 2) : null;
  if (language !== null && language !== "ar" && language !== "en") no(400, "bad_request");
  changed(await owner("select 1 as one from public.profiles where id = $1 and is_active", [c.var.person])); // also before the first password is chosen
  const phone = b.has("phone") ? b.textOrNull("phone", 20)?.trim() || null : null;
  if (phone && !/^\+?[\d ()-]{6,20}$/.test(phone)) no(400, "bad_phone");
  await owner(
    `update public.profiles set language = coalesce($2, language), phone = case when $3 then $4 else phone end, seen_welcome = seen_welcome or $5 where id = $1`,
    [c.var.person, language, b.has("phone"), phone, b.has("seenWelcome")],
  );
  return c.body(null, 204);
});

everyone.post("/me/password", async (c) => {
  const b = await bodyOf(c);
  const result = await choosePassword(c.var.person, b.textOrNull("current", 200), b.text("password", 200), c.req.raw.headers);
  if (result !== "done") no(400, result === "too_short" ? "too_short" : "wrong_password");
  await owner("insert into public.activity (who, what, person_id) values ($1, 'password_chosen', $1)", [c.var.person]);
  return c.body(null, 204);
});

/** The fixed lists. */
everyone.get("/lists", async (c) =>
  c.json(
    await as(c.var.person, async (ask) => ({
      crops: await ask(`select id, name_en as "nameEn", name_ar as "nameAr" from public.crops order by name_en`),
      governorates: await ask(`select id, name_en as "nameEn", name_ar as "nameAr" from public.governorates order by name_en`),
    })),
  ),
);

// ---- Farms, parcels and results -------------------------------------------------------------------

const roleOf = async (ask: Ask): Promise<string | null> => (await ask("select private.my_role() as role"))[0]!.role;

const STATE = `json_build_object('when', x.horizon, 'state', x.status, 'cause', x.main_cause, 'score', x.score, 'vegetation', x.vegetation, 'chlorophyll', x.chlorophyll,
  'water', x.water, 'salinity', x.salinity, 'picture', coalesce(x.picture_date, x.week_start), 'source', x.source, 'worse', x.worse)`;

/**
 * The parcels a person sees, each with what that person may know:
 *   moderator          states with their numbers, now and the forecasts
 *   admin              no crop health (ADR 0006)
 *   farm owner         only the current state, in one of two levels
 *   inspector          nothing of the model, and not the recorded crop
 */
async function parcelsFor(ask: Ask, only: string | null) {
  const role = await roleOf(ask);
  const results =
    role === "moderator"
      ? `select x.parcel_id, json_agg(${STATE}) as states, bool_or(x.clouds) as clouds from public.current_states($1) x group by x.parcel_id`
      : role === "farm_owner"
        ? `select parcel_id, json_build_array(json_build_object('when', 'now', 'state', state, 'level', level, 'cause', cause, 'picture', picture, 'source', source)) as states, clouds from public.owner_states()`
        : "select null::uuid as parcel_id, null::json as states, false as clouds where false";
  return ask(
    `select p.id, p.farm_id as "farmId", f.name as "farmName", f.name_en as "farmNameEn", p.name, p.name_en as "nameEn", ${role === "inspector" ? "null" : "c.name_en"} as crop,
            p.area_feddan as "areaFeddan", extensions.st_asgeojson(p.boundary)::json as boundary, coalesce(s.states, '[]'::json) as states, coalesce(s.clouds, false) as clouds
     from public.parcels p
     join public.farms f on f.id = p.farm_id
     left join public.crops c on c.id = p.crop_id
     left join (${results}) s on s.parcel_id = p.id
     where p.id = $1 or ($1::uuid is null and f.archived_at is null)`,
    [only],
  );
}

everyone.get("/parcels", async (c) => c.json({ parcels: await as(c.var.person, (ask) => parcelsFor(ask, null)) }));
everyone.get("/parcels/:id", async (c) => {
  const [parcel] = await as(c.var.person, (ask) => parcelsFor(ask, id(c.req.param("id"))));
  return c.json({ parcel: parcel ?? null });
});

/** Every 10 m square of a parcel, all of them: of the current state, or of an older week for moderators. */
everyone.get("/parcels/:id/squares", async (c) => {
  const parcel = id(c.req.param("id"));
  const run = c.req.query("week");
  return c.json({
    squares: await as(c.var.person, async (ask) =>
      (await roleOf(ask)) === "farm_owner"
        ? ask("select x, y, lat, lng, square, state as now, level, cause from public.owner_squares($1)", [parcel])
        : ask(
            `select x, y, lat, lng, square, now, week_1 as "week1", week_2 as "week2", cause, cause_week_1 as "causeWeek1", cause_week_2 as "causeWeek2", score, vegetation, chlorophyll, water, salinity
             from public.parcel_squares($1, $2)`,
            [parcel, run ? id(run) : null],
          ),
    ),
  });
});

/** Every week with its picture, the oldest first. A week under clouds has no state. */
everyone.get("/parcels/:id/weeks", async (c) =>
  c.json({
    weeks: await as(c.var.person, async (ask) => {
      if ((await roleOf(ask)) !== "moderator") no(403, "not_allowed");
      return ask(
        `select s.run_id as run, r.week_start as week, r.picture_date as picture, s.status::text as state, s.main_cause as cause, s.score
         from public.parcel_status s join public.weekly_runs r on r.id = s.run_id
         where s.parcel_id = $1 and s.horizon = 'now' and r.is_published
         union all
         select null, w.week_start, null, 'no_data', null, null from public.cloudy_weeks w join public.parcels p on p.farm_id = w.farm_id
         where p.id = $1 and not exists (select 1 from public.weekly_runs r where r.farm_id = w.farm_id and r.week_start = w.week_start and r.is_published)
         order by week`,
        [id(c.req.param("id"))],
      );
    }),
  }),
);

/** For the moderator's dashboard: their parcels in each of the last ten weeks, and the clear picture before the current one. */
everyone.get("/trend", async (c) =>
  c.json(
    await as(c.var.person, async (ask) => {
      if ((await roleOf(ask)) !== "moderator") no(403, "not_allowed");
      const weeks = await ask(
        `with mine as (select p.id, p.farm_id from public.parcels p join public.farms f on f.id = p.farm_id where f.archived_at is null),
              runs as (select distinct on (farm_id, week_start) id, farm_id, week_start from public.weekly_runs where is_published order by farm_id, week_start, created_at desc),
              weeks as (select week_start from runs where farm_id in (select farm_id from mine)
                        union select week_start from public.cloudy_weeks where farm_id in (select farm_id from mine)
                        order by week_start desc limit 10)
         select w.week_start as week, count(*) filter (where s.status = 'healthy')::int as healthy, count(*) filter (where s.status = 'not_healthy')::int as "notHealthy",
                count(*) filter (where s.status is distinct from 'healthy' and s.status is distinct from 'not_healthy')::int as other
         from weeks w cross join mine m
         left join runs r on r.farm_id = m.farm_id and r.week_start = w.week_start
         left join public.parcel_status s on s.run_id = r.id and s.parcel_id = m.id and s.horizon = 'now'
         group by w.week_start order by w.week_start`,
      );
      const before = await ask(
        `select c.parcel_id as parcel, b.score, coalesce(b.picture_date, b.week_start) as picture
         from public.current_states() c
         cross join lateral (
           select s.score, r.picture_date, r.week_start from public.parcel_status s join public.weekly_runs r on r.id = s.run_id and r.is_published
           where s.parcel_id = c.parcel_id and s.horizon = 'now' and s.status <> 'no_data' and r.week_start < c.week_start
           order by r.week_start desc, r.created_at desc limit 1) b
         where c.horizon = 'now'`,
      );
      return { weeks, before };
    }),
  ),
);

everyone.get("/farms", async (c) =>
  c.json({
    farms: await as(c.var.person, (ask) =>
      ask(
        `select f.id, f.name, f.name_en as "nameEn", f.archived_at as "archivedAt", f.created_at as "createdAt", g.name_en as "governorateEn", g.name_ar as "governorateAr", count(p.id)::int as parcels, coalesce(sum(p.area_feddan), 0) as "areaFeddan"
         from public.farms f left join public.governorates g on g.id = f.governorate_id left join public.parcels p on p.farm_id = f.id
         group by f.id, g.id order by f.name`,
      ),
    ),
  }),
);
/** A small picture of the farm that a phone may keep, or null while there is none. */
everyone.get("/farms/:id/picture", async (c) => {
  const [p] = await as(c.var.person, (ask) => ask("select day, south, west, north, east, encode(image, 'base64') as image from public.farm_pictures where farm_id = $1", [id(c.req.param("id"))]));
  return c.json({ picture: p ? { ...p, image: String(p.image).replace(/\n/g, "") } : null });
});
everyone.get("/farms/:id/owners", async (c) =>
  c.json({ owners: await as(c.var.person, (ask) => ask(`select parcel_id as parcel, owner_id as owner, name, name_en as "nameEn" from public.parcel_owners($1)`, [id(c.req.param("id"))])) }),
);

// ---- People this person may see ---------------------------------------------------------------------

everyone.get("/people", async (c) =>
  c.json({
    people: await as(c.var.person, (ask) =>
      ask(`select id, full_name as "fullName", name_en as "nameEn", username, role, phone, is_active as "isActive", created_at as "createdAt", last_login_at as "lastLogin", must_choose_password as "mustChoosePassword" from public.profiles order by full_name`),
    ),
  }),
);
everyone.get("/access", async (c) => {
  const person = c.req.query("person");
  return c.json({
    access: await as(c.var.person, (ask) =>
      ask(`select id, profile_id as person, farm_id as farm, parcel_id as parcel from public.assignments where $1::uuid is null or profile_id = $1`, [person ? id(person) : null]),
    ),
  });
});

/** Did the owners act? For moderators. */
everyone.get("/parcels/:id/owners", async (c) =>
  c.json({
    owners: await as(c.var.person, (ask) => ask(`select name, name_en as "nameEn", since, done_at as "doneAt", better_at as "betterAt" from public.owner_actions($1)`, [id(c.req.param("id"))])),
  }),
);

// ---- Suggestions: a moderator proposes a visit ------------------------------------------------------------------

everyone.get("/suggestions", async (c) =>
  c.json({
    suggestions: await as(c.var.person, (ask) =>
      ask(
        `select s.id, s.parcel_id as "parcelId", p.name as "parcelName", p.name_en as "parcelNameEn", p.farm_id as "farmId", f.name as "farmName", f.name_en as "farmNameEn",
                private.name_of(s.made_by) as "madeBy", private.name_en_of(s.made_by) as "madeByEn", s.made_at as "madeAt", s.reason, s.squares, s.state, s.answer, s.answered_at as "answeredAt"
         from public.suggestions s join public.parcels p on p.id = s.parcel_id join public.farms f on f.id = p.farm_id
         order by s.state = 'waiting' desc, s.made_at desc limit 500`,
      ),
    ),
  }),
);
everyone.post("/suggestions", async (c) => {
  const b = await bodyOf(c);
  const squares = b.list("squares", 50).map((s) => {
    const { x, y } = (s ?? {}) as { x?: unknown; y?: unknown };
    return Number.isInteger(x) && Number.isInteger(y) ? { x, y } : no(400, "bad_request");
  });
  const [made] = await as(c.var.person, async (ask) => {
    const [all] = await ask("select count(*)::int as n from jsonb_array_elements($2::jsonb) e join public.parcel_pixels x on x.parcel_id = $1 and x.pixel_x = (e ->> 'x')::int and x.pixel_y = (e ->> 'y')::int", [b.id("parcel"), JSON.stringify(squares)]);
    if (squares.length > 0 && all!.n !== squares.length) no(400, "no_square");
    return ask("insert into public.suggestions (parcel_id, made_by, reason, squares) values ($1, private.person(), $2, $3::jsonb) returning id", [b.id("parcel"), b.text("reason", 500).trim(), JSON.stringify(squares)]);
  });
  return c.json({ id: made!.id }, 201);
});

// ---- Alerts of a farm owner -------------------------------------------------------------------------

everyone.get("/alerts", async (c) =>
  c.json({
    alerts: await as(c.var.person, (ask) =>
      ask(
        `select id, parcel_id as parcel, owner_id as owner, main_cause as cause, picture, created_at as "madeAt", read_at as "doneAt", better_at as "betterAt"
         from public.alerts order by created_at desc limit 500`,
      ),
    ),
  }),
);
/** at: when it was tapped, also without internet. The latest tap wins. */
everyone.put("/alerts/:id", async (c) => {
  const b = await bodyOf(c);
  const at = b.has("at") ? time(b.text("at", 40)) : new Date().toISOString();
  const alert = id(c.req.param("id"));
  await as(c.var.person, async (ask) => {
    changed(await ask("select id from public.alerts where id = $1", [alert]));
    await ask("update public.alerts set read_at = case when $2 then $3::timestamptz end where id = $1 and (read_at is null or read_at <= $3::timestamptz)", [alert, b.yes("done"), at]);
  });
  return c.body(null, 204);
});

everyone.put("/push", async (c) => {
  const b = await bodyOf(c);
  await as(c.var.person, (ask) => ask("select public.register_push_token($1, $2::public.device_platform)", [b.text("token", 200), b.text("platform", 10)]));
  return c.body(null, 204);
});
everyone.delete("/push", async (c) => {
  const token = (await bodyOf(c)).text("token", 200);
  await as(c.var.person, (ask) => ask("delete from public.push_tokens where token = $1", [token]));
  return c.body(null, 204);
});

// ---- Requests, photos and reports ---------------------------------------------------------------------

everyone.get("/requests", async (c) => {
  const inspector = c.req.query("inspector");
  return c.json({
    requests: await as(c.var.person, (ask) =>
      ask(
        `select id, parcel_id as "parcelId", parcel_name as "parcelName", parcel_name_en as "parcelNameEn", farm_id as "farmId", farm_name as "farmName", farm_name_en as "farmNameEn",
                inspector_id as "inspectorId", inspector_name as "inspectorName", inspector_name_en as "inspectorNameEn", photos_needed as "photosNeeded", status, requested_at as "requestedAt", closed_at as "closedAt", last_review_note as "lastReviewNote",
                square, pixel_x as x, pixel_y as y
         from public.report_request_list where $1::uuid is null or inspector_id = $1 order by requested_at desc`,
        [inspector ? id(inspector) : null],
      ),
    ),
  });
});

everyone.post("/requests/:id/place", async (c) => {
  const b = await bodyOf(c);
  const [r] = await as(c.var.person, (ask) =>
    ask(`select distance_m as distance, allowed_m as allowed, ok from public.check_inspection_spot($1, $2, $3, $4)`, [id(c.req.param("id")), b.number("lat"), b.number("lng"), b.number("accuracy")]),
  );
  return c.json({ place: r ?? null });
});

/** One photo for an open request. The phone gives it a number, so sending it again changes nothing. */
everyone.put("/requests/:id/photos/:number", async (c) => {
  const number = id(c.req.param("number"));
  const [may] = await as(c.var.person, (ask) => ask("select public.may_send_photos($1) as may", [id(c.req.param("id"))]));
  if (!may!.may) no(404, "not_found");
  if (Number(c.req.header("content-length") ?? 0) > MAX_PHOTO) no(413, "photo_too_big");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > MAX_PHOTO) no(413, "photo_too_big");
  const type = pictureType(bytes);
  if (!type) no(400, "not_a_photo");
  const path = `${c.var.person}/${number}.jpg`; // the name says nothing; the type is kept beside it
  const [have] = await owner("select owner_id from private.files where path = $1", [path]);
  if (!have) await saveFile("photo", path, bytes, type, c.var.person);
  return c.json({ path }, have ? 200 : 201);
});

/** The owners of the parcel and their numbers, only while this request is open. */
everyone.get("/requests/:id/owners", async (c) =>
  c.json({ owners: await as(c.var.person, (ask) => ask(`select name, name_en as "nameEn", phone from public.request_owners($1)`, [id(c.req.param("id"))])) }),
);

everyone.get("/photos/:folder/:name", async (c) => {
  const path = `${c.req.param("folder")}/${c.req.param("name")}`;
  // The person's own photo, or one of a report they may see. No answer says whether another one exists.
  const [may] = await as(c.var.person, (ask) =>
    ask(
      `select 1 as one where (private.my_role() is not null and $2 = private.person()::text) or (select private.is_admin())
         or exists (select 1 from public.inspection_photos where photo_path = $1)`,
      [path, c.req.param("folder")],
    ),
  );
  const file = may && (await readPhoto(path));
  if (!file) no(404, "not_found");
  c.header("content-type", file.type);
  c.header("cache-control", "private, max-age=31536000, immutable"); // a photo never changes
  return c.body(file.bytes);
});

/** The number is made on the phone: the same report sent twice counts once. */
everyone.post("/requests/:id/report", async (c) => {
  const b = await bodyOf(c);
  const [r] = await as(c.var.person, (ask) =>
    ask("select public.submit_report($1, $2, $3, $4, $5, $6::smallint, $7::smallint, $8, $9::text[], coalesce($10::timestamptz, now()), $11) as id", [
      id(c.req.param("id")),
      b.id("number"),
      b.number("lat"),
      b.number("lng"),
      b.number("accuracy"),
      b.numberOrNull("crop"),
      b.numberOrNull("secondCrop"),
      b.textOrNull("note", 500) ?? "",
      b.list("photos", 10).map(String),
      b.has("madeAt") ? time(b.text("madeAt", 40)) : null,
      b.has("notReal") && b.yes("notReal"),
    ]),
  );
  return c.json({ id: r!.id }, 201);
});

everyone.get("/reports", async (c) =>
  c.json({
    reports: await as(c.var.person, (ask) =>
      ask(
        `select id, request_id as "requestId", parcel_id as "parcelId", parcel_name as "parcelName", parcel_name_en as "parcelNameEn", farm_name as "farmName", farm_name_en as "farmNameEn",
                inspector_id as "inspectorId", inspector_name as "inspectorName", inspector_name_en as "inspectorNameEn", photo_date as "photoDate", received_at as "receivedAt", after_cancelling as "afterCancelling", after_switching_off as "afterSwitchingOff", position_not_real as "positionNotReal", reviewed_at as "reviewedAt", gps_accuracy_m as "gpsAccuracyM", distance_to_parcel_m as "distanceM", lat, lng,
                crop_id as "cropId", second_crop_id as "secondCropId", is_mixed_parcel as "isMixed", note, review, review_note as "reviewNote",
                photo_paths as "photoPaths", for_square as "forSquare"
         from public.inspection_list order by photo_date desc`,
      ),
    ),
  }),
);

// ---- Sensor boxes ---------------------------------------------------------------------------------------

everyone.get("/sensors", async (c) => {
  const parcel = c.req.query("parcel");
  return c.json({
    sensors: await as(c.var.person, (ask) =>
      ask(
        `select d.id, d.parcel_id as "parcelId", d.name, d.name_en as "nameEn", d.is_active as "isActive", d.last_seen_at as "lastSeenAt", r.latest
         from public.devices d left join lateral (
           select json_build_object('measuredAt', measured_at, 'soilMoisturePct', soil_moisture_pct, 'airTempC', air_temp_c, 'airHumidityPct', air_humidity_pct, 'batteryV', battery_v) as latest
           from public.sensor_readings where device_id = d.id order by measured_at desc limit 1) r on true
         where $1::uuid is null or d.parcel_id = $1 order by d.name`,
        [parcel ? id(parcel) : null],
      ),
    ),
  });
});

