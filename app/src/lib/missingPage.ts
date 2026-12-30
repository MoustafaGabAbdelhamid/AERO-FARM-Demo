// The website loads the code of a page when it is first opened. That fails without internet, and after a new
// release for everybody who still has the old website open: its files are gone then.
import { Platform } from "react-native";

export const isMissingPage = (e: Error) => Platform.OS === "web" && /Loading module|AsyncRequire/.test(`${e.name} ${e.message}`);

const LAST = "aerofarm.reloaded"; // so that it never reloads again and again
/** Loads the website anew: at once when there is internet, or else as soon as it is back. */
export function loadAgain(): (() => void) | void {
  if (navigator.onLine === false) {
    const reload = () => window.location.reload();
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }
  if (Date.now() - Number(sessionStorage.getItem(LAST) ?? 0) < 60_000) return;
  sessionStorage.setItem(LAST, String(Date.now()));
  window.location.reload();
}
