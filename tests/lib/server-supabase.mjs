// Acting as a person on today's server (Supabase): the same calls the app makes, and some it shouldn't.
import { createClient } from "@supabase/supabase-js";

import { NO_PROFILE, PASSWORD } from "../made-up/data.mjs";

const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
export const email = (username) => `${username}@people.aerofarm.invalid`;

/** The owner of the database, who skips the access rules. Only for made-up data that no person can make. */
export function ownerOf(copy) {
  const c = createClient(copy.url, copy.secretKey, quiet);
  const must = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    async makePeople(people, password) {
      const id = {};
      for (const { username } of people) id[username] = must(await c.auth.admin.createUser({ email: email(username), password, email_confirm: true })).user.id;
      must(await c.from("profiles").insert(people.filter((p) => p.role).map((p) => ({ id: id[p.username], ...p }))));
      return id;
    },
    pixels: async (parcel) => must(await c.from("parcel_pixels").select("pixel_x, pixel_y").eq("parcel_id", parcel).limit(1000)),
    insert: async (table, rows, back = false) => must(await (back ? c.from(table).insert(rows).select() : c.from(table).insert(rows))),
    switchOff: async (person) => must(await c.from("profiles").update({ is_active: false }).eq("id", person)),
  };
}

export function connect(copy, Refused) {
  const client = () => createClient(copy.url, copy.publicKey, quiet);

  /** The answer, or an error that says whether the server refused or something broke. */
  function answer({ data, error, status }) {
    if (!error) return data;
    const code = error.context?.status ?? error.status ?? status;
    const no = error.code === "42501" || [401, 403].includes(Number(code)) || /not allowed|permission denied|row-level security/i.test(error.message ?? "");
    throw no ? new Refused(error.message) : new Error(`${error.code ?? code ?? ""} ${error.message}`);
  }
  /** The database doesn't complain about rows a person may not touch: it changes nothing. */
  const changed = (result) => {
    const rows = answer(result);
    if (!rows?.length) throw new Refused("nothing was changed");
    return rows;
  };

  function person(c, uid) {
    const read = async (table, columns) => answer(await c.from(table).select(columns));
    const call = async (name, args) => answer(await c.rpc(name, args));
    const manage = async (body) => answer(await c.functions.invoke("manage-person", { body }));
    return {
      id: uid,

      // What everybody asks for
      me: async () => (await read("profiles", "id, username, full_name, role, phone, is_active, language")).find((p) => p.id === uid) ?? null,
      farms: async () => (await read("farms", "id, name")).map((f) => ({ id: f.id, name: f.name })),
      parcels: async () => (await read("parcel_shapes", "id, name, farm_id, crop_en")).map((p) => ({ id: p.id, name: p.name, farm: p.farm_id, crop: p.crop_en })),
      states: async () =>
        (await read("parcel_latest_status", "parcel_id, horizon, status, score, picture_date")).map((s) => ({
          parcel: s.parcel_id,
          when: { now: "now", week_1: "next week", week_2: "in 2 weeks" }[s.horizon],
          state: s.status,
          score: s.score,
          picture: s.picture_date,
        })),
      squares: async (parcel) => (await call("parcel_pixel_map", { p_parcel: parcel })).map((s) => ({ x: s.pixel_x, y: s.pixel_y, state: s.now, at: [s.centre_lat, s.centre_lng] })),
      history: async (parcel) => answer(await c.from("parcel_status").select("run_id, status, score").eq("parcel_id", parcel).eq("horizon", "now")),
      people: async () => (await read("profiles", "id, username, full_name, role, phone, is_active")).map((p) => ({ id: p.id, username: p.username, name: p.full_name, role: p.role, phone: p.phone, active: p.is_active })),
      access: async () => (await read("assignments", "id, profile_id, farm_id, parcel_id")).map((a) => ({ id: a.id, person: a.profile_id, farm: a.farm_id, parcel: a.parcel_id })),
      logOut: async () => answer(await c.auth.signOut({ scope: "local" })),
      setLanguage: async (language) => changed(await c.from("profiles").update({ language }).eq("id", uid).select("id")),

      // Farm owner
      alerts: async () => (await read("alerts", "id, parcel_id, owner_id, kind, read_at")).map((a) => ({ id: a.id, parcel: a.parcel_id, owner: a.owner_id, kind: a.kind, done: !!a.read_at })),
      setAlertDone: async (id, done) => changed(await c.from("alerts").update({ read_at: done ? new Date().toISOString() : null }).eq("id", id).select("id")),

      // Inspector
      requests: async () =>
        (await read("report_request_list", "id, parcel_id, inspector_id, status, photos_needed, square, last_review_note")).map((r) => ({
          id: r.id,
          parcel: r.parcel_id,
          inspector: r.inspector_id,
          state: r.status,
          photos: r.photos_needed,
          reason: r.last_review_note,
          middle: middle(r.square?.coordinates[0]),
        })),
      checkPlace: async (request, [lat, lng], accuracy = 5) => {
        const [r] = await call("check_inspection_spot", { p_request: request, p_lat: lat, p_lng: lng, p_accuracy_m: accuracy });
        return r ? { ok: r.ok, distance: r.distance_m } : null;
      },
      uploadPhoto: async (bytes, path = `${uid}/${crypto.randomUUID()}.jpg`) =>
        answer(await c.storage.from("inspection-photos").upload(path, bytes, { contentType: "image/jpeg" })).path,
      sendReport: async ({ request, at: [lat, lng], crop, secondCrop = null, note = "", photos }) =>
        call("submit_report", { p_request: request, p_lat: lat, p_lng: lng, p_accuracy_m: 5, p_crop: crop, p_second_crop: secondCrop, p_note: note, p_photos: photos }),
      reports: async () =>
        (await read("inspection_list", "id, request_id, parcel_id, inspector_id, review, review_note, crop_id, note, photo_paths")).map((r) => ({
          id: r.id,
          request: r.request_id,
          parcel: r.parcel_id,
          inspector: r.inspector_id,
          review: r.review,
          reason: r.review_note,
          crop: r.crop_id,
          note: r.note,
          photos: r.photo_paths ?? [],
        })),
      photo: async (path) => {
        const { data, error } = await c.storage.from("inspection-photos").download(path);
        if (error) throw new Refused("no photo"); // the server doesn't say whether it exists
        return (await data.arrayBuffer()).byteLength;
      },

      // Admin
      crops: async () => (await read("crops", "id, name_en")).map((r) => ({ id: r.id, name: r.name_en })),
      governorates: async () => (await read("governorates", "id, name_en")).map((r) => ({ id: r.id, name: r.name_en })),
      addPerson: async (p) => manage({ action: "create", person: p }),
      newPassword: async (id) => manage({ action: "reset", profileId: id }),
      setActive: async (id, active) => changed(await c.from("profiles").update({ is_active: active }).eq("id", id).select("id")),
      give: async (who, farm, parcel = null) => changed(await c.from("assignments").insert({ profile_id: who, farm_id: farm, parcel_id: parcel, assigned_by: uid }).select("id"))[0].id,
      takeAway: async (id) => changed(await c.from("assignments").delete().eq("id", id).select("id")),
      renameFarm: async (id, name) => changed(await c.from("farms").update({ name }).eq("id", id).select("id")),
      changeCrop: async (parcel, crop) => changed(await c.from("parcels").update({ crop_id: crop }).eq("id", parcel).select("id")),
      setEnglishName: async (ar, en) => answer(await c.from("name_fixes").upsert({ ar, en })),
      addFarm: async ({ name, governorate, parcels }) => {
        const made = await call("admin_import_farm", { p_governorate: governorate, p_farm_name: name, p_kml_path: "made-up.kml", p_parcels: parcels });
        for (const parcel of made.parcels) await call("admin_build_pixels", { p_parcel: parcel });
        return made.farm;
      },
      askForReports: async (inspector, squares) => call("admin_request_reports", { p_inspector: inspector, p_squares: squares }),
      cancelRequest: async (id) => call("admin_cancel_request", { p_request: id }),
      review: async (report, approve, reason = null) => call("admin_review_report", { p_report: report, p_approve: approve, p_reason: reason }),
      addSensorBox: async (parcel, name) => (await call("admin_create_device", { p_parcel: parcel, p_name: name }))[0].device_id,
      sensorBoxes: async () => read("devices", "id, name, parcel_id, is_active"),
    };
  }

  const middle = (ring) => ring && [1, 0].map((i) => ring.slice(0, -1).reduce((s, p) => s + p[i], 0) / (ring.length - 1));

  return {
    PASSWORD,
    NO_PROFILE,
    /** Somebody who isn't logged in. */
    visitor: () => person(client(), null),
    async login(username, password = PASSWORD) {
      const c = client();
      const { data, error } = await c.auth.signInWithPassword({ email: email(username), password });
      if (error) throw new Refused(error.message);
      return person(c, data.user.id);
    },
    /** Somebody tries to make their own account. */
    async signUp(username, password) {
      const { data, error } = await client().auth.signUp({ email: email(username), password });
      if (error) throw new Refused(error.message);
      return !!data.user;
    },
  };
}
