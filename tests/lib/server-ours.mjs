// Acting as a person on the new backend: the same calls the app makes, and some it shouldn't.
import { NO_PROFILE, PASSWORD } from "../made-up/data.mjs";
import { sql } from "./copy-ours.mjs";

const json = (v) => `$made$${JSON.stringify(v)}$made$::jsonb`;

/** The owner of the database, who skips the access rules. Only for made-up data that no person can make. */
export function ownerOf() {
  const insert = async (table, rows, back = false) => {
    const columns = Object.keys(rows[0]).map((k) => `"${k}"`).join(", ");
    const out = sql(`with made as (insert into public.${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table}, ${json(rows)}) returning *) ${back ? "select coalesce(json_agg(made), '[]') from made" : "select 0 from made limit 0"};`);
    return back ? JSON.parse(out) : [];
  };
  return {
    /** Their passwords are stored the way Supabase did it, so the tests also show that old passwords work. */
    async makePeople(people, password) {
      const id = Object.fromEntries(people.map((p) => [p.username, crypto.randomUUID()]));
      const list = json(people.map((p) => ({ ...p, id: id[p.username], password })));
      sql(`insert into login."user" (id, name, email, username, "emailVerified") select id, username, username || '@people.aerofarm.invalid', username, true from jsonb_to_recordset(${list}) as x(id uuid, username text);
           insert into login.account ("userId", "accountId", "providerId", password) select id, id::text, 'credential', extensions.crypt(password, extensions.gen_salt('bf', 6)) from jsonb_to_recordset(${list}) as x(id uuid, password text);`);
      await insert("profiles", people.filter((p) => p.role).map((p) => ({ id: id[p.username], ...p })));
      return id;
    },
    pixels: async (parcel) => JSON.parse(sql(`select coalesce(json_agg(json_build_object('pixel_x', pixel_x, 'pixel_y', pixel_y)), '[]') from public.parcel_pixels where parcel_id = '${parcel}';`)),
    insert,
    switchOff: async (person) => sql(`update public.profiles set is_active = false where id = '${person}';`),
  };
}

/** Asks the database itself with the rights of this person, as if there was no backend in between. */
export function inDatabase(personId, question) {
  try {
    return JSON.parse(sql(`begin; set local role person; select set_config('app.person', '${personId}', true) is null; select '@@' || coalesce(json_agg(x), '[]')::text from (${question}) x; rollback;`).split("@@")[1]);
  } catch (e) {
    if (/permission denied/.test(e.stderr)) return "refused";
    throw e;
  }
}

export function connect(copy, Refused) {
  const headers = { "x-aerofarm-version": "9.0.0", "x-aerofarm-client": "phone" };

  function person(key, uid) {
    const ask = async (method, path, body) => {
      const raw = body instanceof Uint8Array || body instanceof ArrayBuffer;
      const r = await fetch(`${copy.url}/v1${path}`, {
        method,
        headers: { ...headers, ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body && !raw ? { "content-type": "application/json" } : {}) },
        body: body && !raw ? JSON.stringify(body) : body,
      });
      if (r.ok) return r.status === 204 ? null : (r.headers.get("content-type") ?? "").includes("json") ? r.json() : r.arrayBuffer();
      const { error } = await r.json().catch(() => ({ error: `status ${r.status}` }));
      throw [401, 403, 404].includes(r.status) ? new Refused(error) : new Error(error);
    };
    const get = (path) => ask("GET", path);
    return {
      id: uid,
      me: async () => {
        const { person: p } = await get("/me");
        return p && { ...p, full_name: p.fullName, is_active: p.isActive };
      },
      farms: async () => (await get("/farms")).farms,
      parcels: async () => (await get("/parcels")).parcels.map((p) => ({ id: p.id, name: p.name, farm: p.farmId, crop: p.crop })),
      states: async () =>
        (await get("/parcels")).parcels.flatMap((p) =>
          p.states.map((s) => ({ parcel: p.id, when: { now: "now", week_1: "next week", week_2: "in 2 weeks" }[s.when], state: s.state, score: s.score, level: s.level, picture: s.picture, clouds: p.clouds })),
        ),
      squares: async (parcel) => (await get(`/parcels/${parcel}/squares`)).squares.map((s) => ({ x: s.x, y: s.y, state: s.now, at: [s.lat, s.lng] })),
      history: async (parcel) => (await get(`/parcels/${parcel}/weeks`)).weeks,
      everything: async (path) => get(path),
      people: async () => (await get("/people")).people.map((p) => ({ id: p.id, username: p.username, name: p.fullName, role: p.role, phone: p.phone, active: p.isActive })),
      access: async () => (await get("/access")).access,
      logOut: async () => ask("POST", "/logout"),
      setLanguage: async (language) => ask("PATCH", "/me", { language }),

      // Farm owner
      alerts: async () => (await get("/alerts")).alerts.map((a) => ({ id: a.id, parcel: a.parcel, owner: a.owner, picture: a.picture, done: !!a.doneAt, better: !!a.betterAt })),
      setAlertDone: async (id, done) => ask("PUT", `/alerts/${id}`, { done }),

      // Inspector
      requests: async () =>
        (await get("/requests")).requests.map((r) => ({
          id: r.id,
          parcel: r.parcelId,
          inspector: r.inspectorId,
          x: r.x,
          y: r.y,
          state: r.status,
          photos: r.photosNeeded,
          reason: r.lastReviewNote,
          middle: middle(r.square?.coordinates[0]),
        })),
      checkPlace: async (request, [lat, lng], accuracy = 5) => {
        const { place } = await ask("POST", `/requests/${request}/place`, { lat, lng, accuracy });
        return place && { ok: place.ok, distance: place.distance };
      },
      uploadPhoto: async (request, bytes, number = crypto.randomUUID()) => (await ask("PUT", `/requests/${request}/photos/${number}`, new Uint8Array(bytes))).path,
      sendReport: async ({ request, at: [lat, lng], crop, secondCrop = null, note = "", photos, number = crypto.randomUUID() }) => ask("POST", `/requests/${request}/report`, { number, lat, lng, accuracy: 5, crop, secondCrop, note, photos }),
      reports: async () =>
        (await get("/reports")).reports.map((r) => ({ id: r.id, request: r.requestId, parcel: r.parcelId, inspector: r.inspectorId, review: r.review, reason: r.reviewNote, crop: r.cropId, note: r.note, photos: r.photoPaths })),
      photo: async (path) => (await get(`/photos/${path}`)).byteLength,

      // Admin
      crops: async () => (await get("/lists")).crops.map((r) => ({ id: r.id, name: r.nameEn })),
      governorates: async () => (await get("/lists")).governorates.map((r) => ({ id: r.id, name: r.nameEn })),
      addPerson: async (p) => ask("POST", "/admin/people", p),
      newPassword: async (id) => ask("POST", `/admin/people/${id}/password`),
      setActive: async (id, active) => ask("PATCH", `/admin/people/${id}`, { active }),
      give: async (who, farm, parcel = null) => (await ask("POST", `/admin/people/${who}/access`, { farm, parcels: parcel && [parcel] })).ids[0],
      takeAway: async (id, requests) => ask("DELETE", `/admin/access/${id}`, { requests }),
      choosePassword: async (password, current) => ask("POST", "/me/password", { password, current }),
      change: async (what) => ask("PATCH", "/me", what),
      send: ask,
      renameFarm: async (id, name) => ask("PATCH", `/admin/farms/${id}`, { name }),
      changeCrop: async (parcel, crop) => ask("PATCH", `/admin/parcels/${parcel}`, { crop }),
      nameInEnglish: async (kind, id, nameEn) => ask("PATCH", `/admin/${kind}/${id}`, { nameEn }),
      addFarm: async ({ name, governorate, parcels, kml }) => (await ask("POST", "/admin/farms", { name, governorate, parcels, kml })).farm,
      askForReports: async (inspector, squares) => (await ask("POST", "/admin/requests", { inspector, squares })).made,
      cancelRequest: async (id) => ask("POST", `/admin/requests/${id}/cancel`),
      review: async (report, approve, reason = null) => ask("POST", `/admin/reports/${report}/review`, { approve, reason }),
      addSensorBox: async (parcel, name) => (await ask("POST", "/admin/sensors", { parcel, name })).id,
      sensorBoxes: async () => (await get("/sensors")).sensors,
    };
  }

  const middle = (ring) => ring && [1, 0].map((i) => ring.slice(0, -1).reduce((s, p) => s + p[i], 0) / (ring.length - 1));

  return {
    PASSWORD,
    NO_PROFILE,
    visitor: () => person(null, null),
    async login(username, password = PASSWORD) {
      const r = await fetch(`${copy.url}/v1/login`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
      const answer = await r.json();
      if (!r.ok) throw new Refused(answer.error);
      return person(answer.key, answer.id);
    },
    /** Nobody can make their own account: there is no address for it. */
    async signUp(username, password) {
      for (const path of ["/v1/signup", "/v1/people", "/api/auth/sign-up/email", "/v1/auth/sign-up/email"]) {
        const r = await fetch(copy.url + path, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ username, email: `${username}@example.invalid`, name: username, password }) });
        if (r.ok) return true;
      }
      throw new Refused("no sign-up");
    },
  };
}
