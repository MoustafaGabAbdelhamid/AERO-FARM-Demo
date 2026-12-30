// The phone's own store for what must survive without internet. Everything in it is encrypted (AES-256-GCM).
// Its key is in the phone's secure storage, so a copy of the files alone is of no use.
import { AESEncryptionKey, AESKeySize, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import "@/lib/storageSetup";

const PREFIX = "aerofarm.safe.";
const KEY = "aerofarm.key";
// The browser has no secure storage. It is used there only by the tests.
const keyStore =
  Platform.OS === "web"
    ? { get: async () => localStorage.getItem(KEY), set: async (v: string) => localStorage.setItem(KEY, v), remove: async () => localStorage.removeItem(KEY) }
    : { get: () => SecureStore.getItemAsync(KEY), set: (v: string) => SecureStore.setItemAsync(KEY, v), remove: () => SecureStore.deleteItemAsync(KEY) };

let key: Promise<AESEncryptionKey> | null = null;
const theKey = () =>
  (key ??= (async () => {
    const saved = await keyStore.get();
    if (saved) return AESEncryptionKey.import(saved, "base64");
    const made = await AESEncryptionKey.generate(AESKeySize.AES256);
    await keyStore.set(await made.encoded("base64"));
    return made;
  })());

// One after the other for each name, so that an older value never lands on top of a newer one.
const lines = new Map<string, Promise<unknown>>();
function inLine<T>(name: string, work: () => Promise<T>): Promise<T> {
  const next = (lines.get(name) ?? Promise.resolve()).catch(() => {}).then(work);
  lines.set(name, next);
  return next;
}

export const safe = {
  put: (name: string, value: unknown): Promise<void> =>
    inLine(name, async () => {
      const sealed = await aesEncryptAsync(new TextEncoder().encode(JSON.stringify(value)), await theKey());
      localStorage.setItem(PREFIX + name, await sealed.combined("base64"));
    }),
  get: <T>(name: string): Promise<T | null> =>
    inLine(name, async () => {
      const text = localStorage.getItem(PREFIX + name);
      if (!text) return null;
      try {
        return JSON.parse(new TextDecoder().decode((await aesDecryptAsync(AESSealedData.fromCombined(text), await theKey())) as Uint8Array)) as T;
      } catch {
        localStorage.removeItem(PREFIX + name); // damaged, or from another key: it can't be read any more
        return null;
      }
    }),
  remove: (name: string): Promise<void> => inLine(name, async () => localStorage.removeItem(PREFIX + name)),
  names: (start = ""): string[] =>
    Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "")
      .filter((k) => k.startsWith(PREFIX + start))
      .map((k) => k.slice(PREFIX.length)),
  /** Nothing of the person is left, not even the key. */
  clear: async (): Promise<void> => {
    await Promise.allSettled(lines.values());
    for (const name of safe.names()) localStorage.removeItem(PREFIX + name);
    await keyStore.remove();
    key = null;
  },
};
