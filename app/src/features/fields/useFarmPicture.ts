// A small satellite picture of the farm, kept on the phone: without internet the map shows the squares on it.
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { OFFLINE } from "@/lib/offline/mode";
import { useOnline } from "@/lib/offline/online";

export type FarmPicture = { day: string; south: number; west: number; north: number; east: number; image: string };

export const farmPictureQuery = (farmId: string) => ({
  queryKey: ["farmPicture", farmId],
  queryFn: async () => (await api.get<{ picture: FarmPicture | null }>(`/farms/${farmId}/picture`)).picture,
  staleTime: 24 * 3_600_000,
});

/** Only when it is needed: without internet. The usual map is sharper. */
export function useFarmPicture(farmId: string | undefined): { uri: string; south: number; west: number; north: number; east: number } | null {
  const online = useOnline();
  const p = useQuery({ ...farmPictureQuery(farmId ?? ""), enabled: OFFLINE && !!farmId }).data;
  return OFFLINE && !online && p ? { uri: `data:image/png;base64,${p.image}`, south: p.south, west: p.west, north: p.north, east: p.east } : null;
}
