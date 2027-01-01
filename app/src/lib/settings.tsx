// The person's own settings on this phone: language (English / Arabic) and look (light, dark, or
// the same as the phone). Saved on the phone, so they stay after the app is closed.
//
// Colours: every component reads them with useColors() while it draws, so a change of look repaints the
// page that is open and loses nothing of it: typed text, choices, the place of the map.
// A change of language or look fades the app out, changes it, and fades it in (unless the phone is set to
// reduce motion).
// Language: Arabic reads right to left. The app sets the layout direction itself, on the screen
// tree's top view (see app/_layout.tsx), so it flips at once, with no restart. (The phone's own
// right-to-left switch can't be used: Expo Go resets it every time it opens the app.)
import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Platform, useColorScheme } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { LOOKS } from "@/constants/labels";
import { PALETTES } from "@/constants/theme";
import i18n, { LANG_KEY, savedLanguage, type Lang } from "@/lib/i18n";
import "./storageSetup";

export type ThemeChoice = "light" | "dark" | "system";
const THEME_KEY = "aerofarm.theme.v2"; // no saved choice = the phone's own look

const read = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // The setting just won't be remembered next time.
  }
};

const savedTheme = (): ThemeChoice => {
  const v = read(THEME_KEY);
  return v === "light" || v === "dark" ? v : "system";
};

// The web page's own direction (phones use the top view's direction instead).
function setPageDirection(l: Lang) {
  if (Platform.OS === "web" && typeof document !== "undefined") document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
}
setPageDirection(savedLanguage());

type Settings = {
  theme: ThemeChoice;
  dark: boolean;
  language: Lang;
  rtl: boolean;
  faded: boolean; // out of sight for a moment, while the language or the look changes
  setTheme: (t: ThemeChoice) => void;
  setLanguage: (l: Lang) => void;
};

const SettingsContext = createContext<Settings | null>(null);

/** The fade: half to go out, half to come back. */
export const FADE_MS = 150;

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const still = useReducedMotion();
  const [theme, setThemeState] = useState<ThemeChoice>(savedTheme);
  const [wanted, setWanted] = useState<Lang>(savedLanguage);
  const dark = theme === "dark" || (theme === "system" && system === "dark");
  const [shown, setShown] = useState(() => ({ dark, language: wanted })); // what is on the screen now
  const changing = shown.dark !== dark || shown.language !== wanted;

  // Also when the phone's own setting changes. Out of sight first, then change.
  useEffect(() => {
    if (!changing) return;
    const timer = setTimeout(
      () => {
        if (shown.language !== wanted) {
          setPageDirection(wanted);
          void i18n.changeLanguage(wanted);
        }
        setShown({ dark, language: wanted });
      },
      still ? 0 : FADE_MS,
    );
    return () => clearTimeout(timer);
  }, [changing, dark, wanted, shown.language, still]);

  useEffect(() => {
    if (Platform.OS !== "web") void SystemUI.setBackgroundColorAsync(PALETTES[shown.dark ? "dark" : "light"].page);
  }, [shown.dark]);

  const faded = changing && !still;
  const value = useMemo<Settings>(
    () => ({
      theme,
      dark: shown.dark,
      language: shown.language,
      rtl: shown.language === "ar",
      faded,
      setTheme: (t) => {
        write(THEME_KEY, t);
        setThemeState(t);
      },
      setLanguage: (l) => {
        write(LANG_KEY, l);
        setWanted(l);
      },
    }),
    [theme, shown, faded],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Settings {
  const s = useContext(SettingsContext);
  if (!s) throw new Error("useSettings must be used inside SettingsProvider");
  return s;
}

// Without the provider, in the page that says that the app broke, they are the light ones.
const useLook = () => (useContext(SettingsContext)?.dark ? "dark" : "light");
/** The colours of the look that is on the screen. */
export const useColors = () => PALETTES[useLook()];
/** The states' colours of that look. */
export const useLooks = () => LOOKS[useLook()];
