// The person's own settings on this phone: language (English / Arabic) and look (light, dark, or
// the same as the phone). Saved on the phone, so they stay after the app is closed.
//
// Colours: every screen reads them from constants/theme while it draws. Changing the look swaps the
// colours and redraws the whole app (a new `version`), then returns to where the person was.
// Language: Arabic reads right to left. The app sets the layout direction itself, on the screen
// tree's top view (see app/_layout.tsx), so it flips at once, with no restart. (The phone's own
// right-to-left switch can't be used: Expo Go resets it every time it opens the app.)
import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Platform, useColorScheme } from "react-native";

import { applyStatusPalette } from "@/constants/labels";
import { applyPalette, colors } from "@/constants/theme";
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
  version: number; // changes when the look changes: the app redraws everything
  setTheme: (t: ThemeChoice) => void;
  consumeReturn: () => string | null; // where to go back to after a redraw the person asked for
  setLanguage: (l: Lang) => void;
};

const SettingsContext = createContext<Settings | null>(null);

// Set when the person changes the look on the Account tab, so the redraw brings them back there.
let returnTo: string | null = null;

function paint(dark: boolean) {
  applyPalette(dark);
  applyStatusPalette(dark);
  if (Platform.OS !== "web") void SystemUI.setBackgroundColorAsync(colors.page);
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [theme, setThemeState] = useState<ThemeChoice>(savedTheme);
  const [language, setLanguageState] = useState<Lang>(savedLanguage);
  const dark = theme === "dark" || (theme === "system" && system === "dark");
  const [painted, setPainted] = useState<{ dark: boolean; version: number }>(() => {
    paint(dark);
    return { dark, version: 0 };
  });

  // Repaint when the choice or the phone's own setting changes.
  useEffect(() => {
    if (painted.dark === dark) return;
    paint(dark);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the redraw must follow the repaint
    setPainted((p) => ({ dark, version: p.version + 1 }));
  }, [dark, painted.dark]);

  const value = useMemo<Settings>(
    () => ({
      theme,
      dark: painted.dark,
      language,
      rtl: language === "ar",
      version: painted.version,
      setTheme: (t) => {
        write(THEME_KEY, t);
        returnTo = "/account";
        setThemeState(t);
      },
      consumeReturn: () => {
        const r = returnTo;
        returnTo = null;
        return r;
      },
      setLanguage: (l) => {
        if (l === language) return;
        write(LANG_KEY, l);
        setPageDirection(l);
        void i18n.changeLanguage(l);
        setLanguageState(l);
      },
    }),
    [theme, painted, language],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Settings {
  const s = useContext(SettingsContext);
  if (!s) throw new Error("useSettings must be used inside SettingsProvider");
  return s;
}
