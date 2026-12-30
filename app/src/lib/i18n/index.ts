// Translations. Every word the user sees comes from en.json / ar.json, never hard-coded in a screen.
// The app starts in the phone's language (Arabic or English; English for any other). The person can
// choose another one in the Account tab, and that choice is kept on this phone.
import { getLocales } from "expo-localization";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

import "../storageSetup";
import ar from "./ar.json";
import en from "./en.json";
import { teachCounting } from "./plurals";

export type Lang = "en" | "ar";
// ".v2": the first version saved its own default here (Arabic), so an old saved value may not be a choice.
export const LANG_KEY = "aerofarm.lang.v2";

/** The phone's language if the app has it, otherwise English. */
export function phoneLanguage(): Lang {
  return getLocales()[0]?.languageCode === "ar" ? "ar" : "en";
}

/** What the person chose on this phone; until they choose, the phone's language. */
export function savedLanguage(): Lang {
  try {
    const saved = globalThis.localStorage?.getItem(LANG_KEY);
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // Nothing can be read: follow the phone.
  }
  return phoneLanguage();
}

teachCounting();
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
