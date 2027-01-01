// Suggestions: a moderator marks squares of a parcel and says why somebody should go there. The admin
// accepts (which asks an inspector for the reports) or declines with a reason. A moderator reads their own.
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { statusOf } from "@/constants/labels";
import { toCause, toSquare, type SquareAnswer } from "@/features/fields/fieldsRepo";
import { both } from "@/lib/names";
import { make } from "@/lib/offline/outbox";

export type Suggestion = {
  id: string;
  parcelId: string;
  parcelName: string;
  farmId: string;
  farmName: string;
  madeBy: string;
  madeAt: string;
  reason: string;
  squares: { x: number; y: number }[];
  state: "waiting" | "accepted" | "declined";
  answer: string | null; // the admin's reason
};
type Answer = Suggestion & { parcelNameEn: string | null; farmNameEn: string | null; madeByEn: string | null };

/** What the admin may see of a parcel's crop health, and only while its suggestion waits. */
type HealthAnswer = { state: string; cause: string | null; level: number; picture: string; clouds: boolean; squares: SquareAnswer[] };
export const suggestionHealth = async (id: string) => {
  const { health: h } = await api.get<{ health: HealthAnswer | null }>(`/admin/suggestions/${id}`);
  return h && { status: statusOf(h.state, null, h.level), cause: toCause(h.cause), picture: h.picture, clouds: h.clouds, squares: h.squares.map(toSquare) };
};

export const suggestionsRepo = {
  list: async (): Promise<Suggestion[]> =>
    (await api.get<{ suggestions: Answer[] }>("/suggestions")).suggestions.map(({ parcelNameEn, farmNameEn, madeByEn, ...s }) => ({
      ...s,
      parcelName: both(s.parcelName, parcelNameEn),
      farmName: both(s.farmName, farmNameEn),
      madeBy: both(s.madeBy, madeByEn),
    })),
  make: (parcelId: string, about: string, squares: { x: number; y: number }[], reason: string) => make({ kind: "suggest", about, method: "POST", path: "/suggestions", body: { parcel: parcelId, squares, reason: reason.trim() } }),
  accept: async (s: Suggestion, inspectorId: string, photos: number): Promise<number> =>
    ((await make({ kind: "suggestion", about: s.parcelName, method: "POST", path: `/admin/suggestions/${s.id}`, body: { accept: true, inspector: inspectorId, photos } })).answer as { made: number } | undefined)?.made ?? s.squares.length,
  decline: (s: Suggestion, answer: string) => make({ kind: "suggestion", about: s.parcelName, method: "POST", path: `/admin/suggestions/${s.id}`, body: { accept: false, answer: answer.trim() } }),
};

export const useSuggestions = (wanted = true) => useQuery({ queryKey: ["suggestions"], queryFn: suggestionsRepo.list, enabled: wanted });
