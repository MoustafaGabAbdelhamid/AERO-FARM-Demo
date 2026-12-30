import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { both } from "@/lib/names";

/** An owner of the parcel and their newest alert. since null: never had one. */
export type OwnerAction = { name: string; since: string | null; doneAt: string | null; betterAt: string | null };

/** Did the owners act? For moderators and the admin. */
export const useOwnerActions = (parcelId: string) =>
  useQuery({
    queryKey: ["ownerActions", parcelId],
    queryFn: async (): Promise<OwnerAction[]> =>
      (await api.get<{ owners: (OwnerAction & { nameEn: string | null })[] }>(`/parcels/${parcelId}/owners`)).owners.map(({ nameEn, ...o }) => ({ ...o, name: both(o.name, nameEn) })),
  });
