// "The Admin gave you Long parcel": what changed since the owner last opened the app on this phone.
import { useEffect, useMemo, useState } from "react";

import "@/lib/storageSetup";
import type { Field } from "./types";

const KEY = "aerofarm.parcels."; // + the person
type Known = Record<string, string>; // the parcels of the last time: id and name

const read = (person: string): Known | null => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY + person) ?? "null") as Known | null;
  } catch {
    return null;
  }
};

export function useNews(person: string | undefined, parcels: Field[] | undefined): { got: string[]; lost: string[]; dismiss: () => void } {
  const [known, setKnown] = useState<Known | null>(() => (person ? read(person) : null));
  const now = useMemo<Known | null>(() => (parcels ? Object.fromEntries(parcels.map((p) => [p.id, p.name])) : null), [parcels]);
  const dismiss = () => {
    if (!person || !now) return;
    try {
      globalThis.localStorage?.setItem(KEY + person, JSON.stringify(now));
    } catch {
      // Then the line comes once more.
    }
    setKnown(now);
  };
  // The first time on this phone there is nothing to compare with.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what is remembered follows what was loaded
    if (now && !known) dismiss();
  });
  if (!now || !known) return { got: [], lost: [], dismiss };
  return { got: Object.keys(now).filter((id) => !(id in known)).map((id) => now[id]), lost: Object.keys(known).filter((id) => !(id in now)).map((id) => known[id]), dismiss };
}
