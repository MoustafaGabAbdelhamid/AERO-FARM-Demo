// Where the phone is, only for "how far is it". It never asks: the question comes on the request's page.
import { useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";

import type { LatLng } from "./geo";

export function useLastPosition(): LatLng | null {
  return (
    useQuery({
      queryKey: ["position"],
      staleTime: 60_000,
      retry: false,
      queryFn: async () => {
        if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
        const p = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ?? null;
        return p && { latitude: p.coords.latitude, longitude: p.coords.longitude };
      },
    }).data ?? null
  );
}
