// The two settings in the Account tab, each chosen from a list: the app's language and its look.
import { useTranslation } from "react-i18next";

import type { Lang } from "@/lib/i18n";
import { useSettings, type ThemeChoice } from "@/lib/settings";
import { SelectList } from "./SelectList";

export function LanguageList() {
  const { t } = useTranslation();
  const { language, setLanguage } = useSettings();
  return (
    <SelectList<Lang>
      label={t("account.language")}
      icon="language"
      value={language}
      onChange={setLanguage}
      choices={[
        // Each language is named in its own words, and the order never changes.
        { value: "ar", label: "العربية", raw: true },
        { value: "en", label: "English", raw: true },
      ]}
    />
  );
}

export function LookList() {
  const { t } = useTranslation();
  const { theme, setTheme } = useSettings();
  return (
    <SelectList<ThemeChoice>
      label={t("account.look")}
      value={theme}
      onChange={setTheme}
      choices={[
        { value: "system", label: t("account.lookSystem"), icon: "phone" },
        { value: "light", label: t("account.lookLight"), icon: "light" },
        { value: "dark", label: t("account.lookDark"), icon: "dark" },
      ]}
    />
  );
}
