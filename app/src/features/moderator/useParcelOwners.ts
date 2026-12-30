import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { both } from "@/lib/names";

/** Farm owner names per parcel of a farm (moderators and admins only). */
export function useParcelOwners(farmId: string, wanted = true) {
  return useQuery({
    queryKey: ["parcelOwners", farmId],
    enabled: wanted,
    queryFn: async () => {
      const { owners } = await api.get<{ owners: { parcel: string; name: string; nameEn: string | null }[] }>(`/farms/${farmId}/owners`);
      const names = new Map<string, string[]>();
      for (const o of owners) names.set(o.parcel, [...(names.get(o.parcel) ?? []), both(o.name, o.nameEn)]);
      return names;
    },
  });
}
