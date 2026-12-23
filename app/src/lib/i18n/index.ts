// Translations. Every word the user sees comes from en.json / ar.json, never hard-coded in a screen.
// The language is the one the person chose on this phone (Account tab), Arabic by default.
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

import "../storageSetup";
import ar from "./ar.json";
import en from "./en.json";

export type Lang = "en" | "ar";
export const LANG_KEY = "aerofarm.lang";

export function savedLanguage(): Lang {
  try {
    return globalThis.localStorage?.getItem(LANG_KEY) === "en" ? "en" : "ar"; // Arabic unless English was chosen
  } catch {
    return "ar";
  }
}

const i18n = createInstance();

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ar: { translation: ar } },
  lng: savedLanguage(),
  fallbackLng: "en",
  interpolation: { escapeValue: false }, // React already escapes text
});

/** A name the database keeps in both languages (crops, governorates): the one for the app language. */
export const localName = (en: string, ar: string | null | undefined) => (i18n.language === "ar" && ar ? ar : en);

export default i18n;
