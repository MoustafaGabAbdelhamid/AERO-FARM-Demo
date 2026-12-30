// Half-made reports. Leaving the page, changing the square or closing the app loses nothing.
import { useSyncExternalStore } from "react";

import { DRAFTS } from "@/lib/offline/mode";
import { photoStore } from "@/lib/offline/photoStore";
import { safe } from "@/lib/offline/safe";

/** Where and when the photos were taken: the report is about that moment, also when it is finished later. */
export type Visit = { lat: number; lng: number; accuracyM: number; distanceM: number; at: string; notReal: boolean };
export type Draft = {
  request: string;
  parcel: string;
  number: string; // of the report
  photos: string[]; // their numbers; the pictures are in the photo store
  visit: Visit | null;
  cropId: number | null;
  twoCrops: boolean;
  secondCropId: number | null;
  note: string;
};
export const photoName = (number: string) => `photo.${number}`;

const NAME = "draft.";
let all: Draft[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export const drafts = {
  list: () => all,
  of: (request: string) => all.find((d) => d.request === request),
  async open() {
    if (!DRAFTS) return;
    all = (await Promise.all(safe.names(NAME).map((n) => safe.get<Draft>(n)))).filter((d) => d !== null);
    tell();
  },
  close() {
    all = [];
    tell();
  },
  save(draft: Draft) {
    all = [...all.filter((d) => d.request !== draft.request), draft];
    tell();
    if (DRAFTS) void safe.put(NAME + draft.request, draft);
  },
  /** After sending the photos belong to the send queue; when it is thrown away they go too. */
  async remove(request: string, withPhotos: boolean) {
    const draft = drafts.of(request);
    all = all.filter((d) => d.request !== request);
    tell();
    if (DRAFTS) await safe.remove(NAME + request);
    if (withPhotos) for (const p of draft?.photos ?? []) await photoStore.remove(photoName(p));
  },
};
const watch = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useDrafts = () => useSyncExternalStore(watch, drafts.list, drafts.list);
