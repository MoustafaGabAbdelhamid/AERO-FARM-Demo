// The hint on a map ("Tap a square to see it") is for the first time: once the person has tapped, it
// never comes back on this device.
import { useState } from "react";

import "./storageSetup";

export function useTapHint(which: "square" | "parcel"): { hint: boolean; tapped: () => void } {
  const key = `aerofarm.tapped.${which}`;
  const [hint, setHint] = useState(() => {
    try {
      return !globalThis.localStorage?.getItem(key);
    } catch {
      return true;
    }
  });
  const tapped = () => {
    setHint(false);
    try {
      globalThis.localStorage?.setItem(key, "1");
    } catch {
      // It will just be shown once more.
    }
  };
  return { hint, tapped };
}
