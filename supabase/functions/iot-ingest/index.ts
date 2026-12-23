// iot-ingest: a sensor box in the field sends its readings here.
//
// How a box calls it (HTTPS POST):
//   URL:     https://<project>.supabase.co/functions/v1/iot-ingest
//   Headers: apikey: <the project's publishable key (public, same as the app)>
//            x-device-key: <this box's own key, shown once to the admin when the box was added>
//            Content-Type: application/json
//   Body, one reading:
//     { "soil_moisture_pct": 31.5, "air_temp_c": 24.1, "air_humidity_pct": 55, "battery_v": 3.9 }
//   or several (e.g. after the box was offline), each with its own time:
//     { "readings": [ { "measured_at": "2026-12-22T08:00:00Z", "soil_moisture_pct": 30 }, ... ] }
//   Every value is optional. measured_at is optional (default: now); a time more than
//   5 minutes in the future or older than 7 days is replaced by "now" (box clocks can be wrong).
//
// Answers: 200 { saved: n } | 400 bad_request | 401 bad_device_key | 413 too_many | 405
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

const MAX_READINGS = 100;
const RANGES: Record<string, [number, number]> = {
  soil_moisture_pct: [0, 100],
  air_temp_c: [-40, 80],
  air_humidity_pct: [0, 100],
  battery_v: [0, 10],
};

const fail = (status: number, error: string) => Response.json({ error }, { status });

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function cleanTime(value: unknown, now: number): string {
  if (typeof value === "string") {
    const t = Date.parse(value);
    if (!Number.isNaN(t) && t <= now + 5 * 60_000 && t >= now - 7 * 86_400_000) {
      return new Date(t).toISOString();
    }
  }
  return new Date(now).toISOString();
}

export default {
  fetch: withSupabase({ auth: "publishable" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "bad_request");

    const key = req.headers.get("x-device-key")?.trim() ?? "";
    if (!/^dev_[0-9a-f]{40}$/.test(key)) return fail(401, "bad_device_key");

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return fail(400, "bad_request");
    }
    if (!body || typeof body !== "object") return fail(400, "bad_request");

    const list: unknown[] = Array.isArray(body.readings) ? body.readings : [body];
    if (list.length === 0) return fail(400, "bad_request");
    if (list.length > MAX_READINGS) return fail(413, "too_many");

    const admin = ctx.supabaseAdmin;
    const { data: device, error: deviceError } = await admin
      .from("devices")
      .select("id, is_active")
      .eq("key_hash", await sha256Hex(key))
      .maybeSingle();
    if (deviceError) return fail(500, "server_error");
    if (!device || !device.is_active) return fail(401, "bad_device_key");

    const now = Date.now();
    const rows = [];
    for (const item of list) {
      if (!item || typeof item !== "object") return fail(400, "bad_request");
      const r = item as Record<string, unknown>;
      const row: Record<string, unknown> = { device_id: device.id, measured_at: cleanTime(r.measured_at, now) };
      let any = false;
      for (const [field, [lo, hi]] of Object.entries(RANGES)) {
        const v = r[field];
        if (v === undefined || v === null) continue;
        if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) return fail(400, "bad_request");
        row[field] = v;
        any = true;
      }
      if (!any) return fail(400, "bad_request");
      rows.push(row);
    }

    const { error } = await admin.from("sensor_readings").insert(rows);
    if (error) return fail(500, "server_error");
    return Response.json({ saved: rows.length });
  }),
};
