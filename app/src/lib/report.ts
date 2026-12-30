// Tells the backend when something breaks in the app, so that it is seen before people call. No names,
// places or typed texts go with it; the backend cleans the message once more.
import { api, ApiError } from "./api";

const told = new Set<string>();

export function reportError(e: unknown, place = "") {
  if (e instanceof ApiError && e.status !== 500) return; // no internet, or a clear answer: nothing is broken
  const what = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  const key = `${what}|${place}`;
  if (told.has(key) || told.size > 20) return; // the same error once for each start
  told.add(key);
  void api.post("/errors", { what: what.slice(0, 1000), place: place.slice(0, 200) }).catch(() => {});
}

type Handler = (error: unknown, isFatal?: boolean) => void;

/** Errors that no page catches. */
export function watchErrors() {
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("error", (e) => reportError(e.error ?? e.message, "window"));
    window.addEventListener("unhandledrejection", (e) => reportError(e.reason, "promise"));
    return;
  }
  const phone = (globalThis as { ErrorUtils?: { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void } }).ErrorUtils;
  const before = phone?.getGlobalHandler();
  phone?.setGlobalHandler((error, isFatal) => {
    reportError(error, "app");
    before?.(error, isFatal);
  });
}
