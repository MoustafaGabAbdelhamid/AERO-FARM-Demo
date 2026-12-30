import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/features/auth/authStore";
import { inspectionsRepo } from "./inspectionsRepo";

/** The report requests given to the logged-in inspector. */
export function useMyRequests(wanted = true) {
  const { profile } = useAuth();
  return useQuery({
    queryKey: ["requests", "mine", profile?.id],
    enabled: wanted && !!profile,
    queryFn: () => inspectionsRepo.requests({ inspectorId: profile!.id }),
  });
}

/** The crop list (it rarely changes). */
export function useCrops() {
  return useQuery({ queryKey: ["crops"], queryFn: inspectionsRepo.crops, staleTime: Infinity });
}
