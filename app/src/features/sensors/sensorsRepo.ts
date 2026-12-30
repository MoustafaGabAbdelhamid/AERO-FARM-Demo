// Sensor boxes (IoT) and their newest reading, on the parcels the person may see (admin: all).
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";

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

// A box that sent nothing for this long is shown as "not sending".
export const SENSOR_QUIET_MINUTES = 30;

export const listSensors = async (parcelId?: string) => (await api.get<{ sensors: Sensor[] }>(`/sensors${parcelId ? `?parcel=${parcelId}` : ""}`)).sensors;

/** The parcel's sensor boxes, refreshed every minute while the screen is open. */
export function useParcelSensors(parcelId: string) {
  return useQuery({
    queryKey: ["sensors", parcelId],
    queryFn: () => listSensors(parcelId),
    refetchInterval: 60_000,
  });
}

export const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
