// What owners, moderators and inspectors ask for. The database's access rules decide which rows they get.
import { Hono } from "hono";
import { randomUUID } from "node:crypto";

import { as, owner } from "./db.ts";
import { MAX_PHOTO, pictureType, readPhoto, saveFile } from "./files.ts";
import { bodyOf, changed, id, no, type App } from "./http.ts";

export const everyone = new Hono<App>();

export const meOf = async (person: string) => {
  const [me] = await owner(
    `select id, full_name as "fullName", username, role, language, is_active as "isActive" from public.profiles where id = $1`, // is switched off: the app says so
    [person],
  );
  return me ?? null;
};

everyone.get("/me", async (c) => c.json({ person: await meOf(c.var.person) }));

everyone.patch("/me", async (c) => {
  const language = (await bodyOf(c)).text("language", 2);
  if (language !== "ar" && language !== "en") no(400, "bad_request");
  changed(await as(c.var.person, (ask) => ask("select 1 as one where private.my_role() is not null")));
  await owner("update public.profiles set language = $2 where id = $1", [c.var.person, language]);
  return c.body(null, 204);
});

/** The fixed lists, and the admin's English spellings of names. */
everyone.get("/lists", async (c) =>
  c.json(
    await as(c.var.person, async (ask) => ({
      crops: await ask(`select id, name_en as "nameEn", name_ar as "nameAr" from public.crops order by name_en`),
      governorates: await ask(`select id, name_en as "nameEn", name_ar as "nameAr" from public.governorates order by name_en`),
      names: await ask("select ar, en from public.name_fixes"),
    })),
  ),
);

// ---- Farms, parcels and results -------------------------------------------------------------------

const PARCELS = `
  select p.id, p.farm_id as "farmId", f.name as "farmName", p.name, p.crop_en as crop, p.area_feddan as "areaFeddan", p.boundary,
         coalesce(s.states, '[]'::json) as states
  from public.parcel_shapes p
  join public.farms f on f.id = p.farm_id
  left join lateral (
    select json_agg(json_build_object('when', x.horizon, 'state', x.status, 'cause', x.main_cause, 'score', x.score, 'vegetation', x.vegetation,
             'chlorophyll', x.chlorophyll, 'water', x.water, 'salinity', x.salinity, 'picture', x.picture_date, 'week', x.week_start, 'source', x.source)) as states
    from public.parcel_latest_status x where x.parcel_id = p.id
  ) s on true`;

everyone.get("/parcels", async (c) => c.json({ parcels: await as(c.var.person, (ask) => ask(PARCELS)) }));
everyone.get("/parcels/:id", async (c) => {
  const [parcel] = await as(c.var.person, (ask) => ask(`${PARCELS} where p.id = $1`, [id(c.req.param("id"))]));
  return c.json({ parcel: parcel ?? null });
});

/** Every 10 m square of a parcel, all of them, for the newest week or an older one. */
everyone.get("/parcels/:id/squares", async (c) => {
  const run = c.req.query("week");
  return c.json({
    squares: await as(c.var.person, (ask) =>
      ask(
        `select pixel_x as x, pixel_y as y, centre_lat as lat, centre_lng as lng, square, now, week_1 as "week1", week_2 as "week2",
                cause, cause_week_1 as "causeWeek1", cause_week_2 as "causeWeek2", score, vegetation, chlorophyll, water, salinity
         from public.parcel_pixel_map($1, $2)`,
        [id(c.req.param("id")), run ? id(run) : null],
      ),
    ),
  });
});

everyone.get("/parcels/:id/weeks", async (c) =>
  c.json({
    weeks: await as(c.var.person, (ask) =>
      ask(
        `select s.run_id as run, r.week_start as week, r.picture_date as picture, s.status as state, s.main_cause as cause, s.score
         from public.parcel_status s join public.weekly_runs r on r.id = s.run_id
         where s.parcel_id = $1 and s.horizon = 'now' and r.is_published order by r.week_start`,
        [id(c.req.param("id"))],
      ),
    ),
  }),
);

everyone.get("/farms", async (c) =>
  c.json({
    farms: await as(c.var.person, (ask) =>
      ask(
        `select f.id, f.name, g.name_en as "governorateEn", g.name_ar as "governorateAr", count(p.id)::int as parcels, coalesce(sum(p.area_feddan), 0) as "areaFeddan"
         from public.farms f left join public.governorates g on g.id = f.governorate_id left join public.parcels p on p.farm_id = f.id
         group by f.id, g.id order by f.name`,
      ),
    ),
  }),
);
everyone.get("/farms/:id/owners", async (c) =>
  c.json({ owners: await as(c.var.person, (ask) => ask(`select parcel_id as parcel, owner_name as name from public.parcel_owners($1)`, [id(c.req.param("id"))])) }),
);

// ---- People this person may see ---------------------------------------------------------------------

everyone.get("/people", async (c) =>
  c.json({
    people: await as(c.var.person, (ask) =>
      ask(`select id, full_name as "fullName", username, role, phone, is_active as "isActive", created_at as "createdAt" from public.profiles order by full_name`),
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

// ---- Alerts of a farm owner -------------------------------------------------------------------------

everyone.get("/alerts", async (c) =>
  c.json({
    alerts: await as(c.var.person, (ask) =>
      ask(
        `select a.id, a.parcel_id as parcel, a.owner_id as owner, a.kind, a.main_cause as cause, a.created_at as "madeAt", a.read_at as "doneAt",
                coalesce(r.picture_date, r.week_start) as picture
         from public.alerts a left join public.weekly_runs r on r.id = a.run_id order by a.created_at desc limit 500`,
      ),
    ),
  }),
);
everyone.put("/alerts/:id", async (c) => {
  const done = (await bodyOf(c)).yes("done");
  changed(await as(c.var.person, (ask) => ask("update public.alerts set read_at = case when $2 then now() end where id = $1 returning id", [id(c.req.param("id")), done])));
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
        `select id, parcel_id as "parcelId", parcel_name as "parcelName", farm_id as "farmId", farm_name as "farmName", inspector_id as "inspectorId",
                inspector_name as "inspectorName", photos_needed as "photosNeeded", status, requested_at as "requestedAt", last_review_note as "lastReviewNote",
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

/** One photo. It gets its own name in the person's own folder. */
everyone.post("/photos", async (c) => {
  changed(await as(c.var.person, (ask) => ask("select 1 as one where private.my_role() = 'inspector'")));
  if (Number(c.req.header("content-length") ?? 0) > MAX_PHOTO) no(413, "photo_too_big");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > MAX_PHOTO) no(413, "photo_too_big");
  const type = pictureType(bytes);
  if (!type) no(400, "not_a_photo");
  const path = `${c.var.person}/${randomUUID()}.${type.split("/")[1]!.replace("jpeg", "jpg")}`;
  await saveFile("photo", path, bytes, type, c.var.person);
  return c.json({ path }, 201);
});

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

everyone.post("/requests/:id/report", async (c) => {
  const b = await bodyOf(c);
  const [r] = await as(c.var.person, (ask) =>
    ask("select public.submit_report($1, $2, $3, $4, $5::smallint, $6::smallint, $7, $8::text[]) as id", [
      id(c.req.param("id")),
      b.number("lat"),
      b.number("lng"),
      b.number("accuracy"),
      b.numberOrNull("crop"),
      b.numberOrNull("secondCrop"),
      b.textOrNull("note", 500) ?? "",
      b.list("photos", 10).map(String),
    ]),
  );
  return c.json({ id: r!.id }, 201);
});

everyone.get("/reports", async (c) =>
  c.json({
    reports: await as(c.var.person, (ask) =>
      ask(
        `select id, request_id as "requestId", parcel_id as "parcelId", parcel_name as "parcelName", farm_name as "farmName", inspector_id as "inspectorId",
                inspector_name as "inspectorName", photo_date as "photoDate", gps_accuracy_m as "gpsAccuracyM", distance_to_parcel_m as "distanceM", lat, lng,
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
        `select d.id, d.parcel_id as "parcelId", d.name, d.is_active as "isActive", d.last_seen_at as "lastSeenAt", r.latest
         from public.devices d left join lateral (
           select json_build_object('measuredAt', measured_at, 'soilMoisturePct', soil_moisture_pct, 'airTempC', air_temp_c, 'airHumidityPct', air_humidity_pct, 'batteryV', battery_v) as latest
           from public.sensor_readings where device_id = d.id order by measured_at desc limit 1) r on true
         where $1::uuid is null or d.parcel_id = $1 order by d.name`,
        [parcel ? id(parcel) : null],
      ),
    ),
  });
});

