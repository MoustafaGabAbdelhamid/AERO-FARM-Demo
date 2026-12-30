// Is there internet? The phone says so, and so does every request that did or didn't arrive.
import * as Network from "expo-network";
import { useSyncExternalStore } from "react";

let online = true;
let contact: number | null = null; // the last time the backend answered
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function noteContact() {
  contact = Date.now();
  if (online) return;
  online = true;
  tell();
}
export function noteOffline() {
  if (!online) return;
  online = false;
  tell();
}
export const isOnline = () => online;
export const lastContact = () => contact;
export const setLastContact = (t: number) => (contact = t);

const watch = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useOnline = () => useSyncExternalStore(watch, isOnline, () => true);

/** Calls back when the phone gets a connection. Whether the backend can be reached, the next request tells. */
export const onConnected = (act: () => void) => {
  const sub = Network.addNetworkStateListener((s) => {
    if (s.isConnected && s.isInternetReachable !== false) act();
    else noteOffline();
  });
  return () => sub.remove();
};
