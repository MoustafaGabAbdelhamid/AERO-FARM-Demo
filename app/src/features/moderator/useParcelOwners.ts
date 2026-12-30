import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

/** Farm owner names per parcel of a farm (moderators and admins only; see parcel_owners). */
export function useParcelOwners(farmId: string) {
  return useQuery({
    queryKey: ["parcelOwners", farmId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("parcel_owners", { p_farm: farmId });
      if (error) throw error;
      const names = new Map<string, string[]>();
      for (const r of (data ?? []) as { parcel_id: string; owner_name: string }[]) names.set(r.parcel_id, [...(names.get(r.parcel_id) ?? []), r.owner_name]);
      return names;
    },
  });
}
