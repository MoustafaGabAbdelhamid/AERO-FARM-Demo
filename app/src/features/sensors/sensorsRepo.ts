// Sensor boxes (IoT) and their newest reading. Row-level security decides which boxes come
// back: the ones on parcels the person may see (admin: all).
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

export type Reading = {
  measuredAt: string;
  soilMoisturePct: number | null;
  airTempC: number | null;
  airHumidityPct: number | null;
  batteryV: number | null;
};

export type Sensor = {
  id: string;
  parcelId: string;
  name: string;
  isActive: boolean;
  lastSeenAt: string | null;
  latest: Reading | null;
};

type ReadingRow = {
  device_id: string;
  measured_at: string;
  soil_moisture_pct: number | null;
  air_temp_c: number | null;
  air_humidity_pct: number | null;
  battery_v: number | null;
};

// A box that sent nothing for this long is shown as "not sending".
export const SENSOR_QUIET_MINUTES = 30;

export async function listSensors(parcelId?: string): Promise<Sensor[]> {
  let q = supabase.from("devices").select("id, parcel_id, name, is_active, last_seen_at").order("name");
  if (parcelId) q = q.eq("parcel_id", parcelId);
  const { data: devices, error } = await q;
  if (error) throw error;
  if (!devices || devices.length === 0) return [];

  // Newest reading per box (a few boxes only, so one small query each).
  const latest = await Promise.all(
    devices.map(async (d) => {
      const { data, error: rErr } = await supabase
        .from("sensor_readings")
        .select("device_id, measured_at, soil_moisture_pct, air_temp_c, air_humidity_pct, battery_v")
        .eq("device_id", d.id)
        .order("measured_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (rErr) throw rErr;
      return data as ReadingRow | null;
    }),
  );

  return devices.map((d, i) => {
    const r = latest[i];
    return {
      id: d.id,
      parcelId: d.parcel_id,
      name: d.name,
      isActive: d.is_active,
      lastSeenAt: d.last_seen_at,
      latest: r
        ? {
            measuredAt: r.measured_at,
            soilMoisturePct: r.soil_moisture_pct,
            airTempC: r.air_temp_c,
            airHumidityPct: r.air_humidity_pct,
            batteryV: r.battery_v,
          }
        : null,
    };
  });
}

/** The parcel's sensor boxes, refreshed every minute while the screen is open. */
export function useParcelSensors(parcelId: string) {
  return useQuery({
    queryKey: ["sensors", parcelId],
    queryFn: () => listSensors(parcelId),
    refetchInterval: 60_000,
  });
}

export const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
