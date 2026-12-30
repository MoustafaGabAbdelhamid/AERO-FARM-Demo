// The app's language and its look, each as one row with the chosen one marked.
import { useTranslation } from "react-i18next";

import type { Lang } from "@/lib/i18n";
import { useSettings, type ThemeChoice } from "@/lib/settings";
import { Segments } from "./Form";

/** Each language is named in its own words, and the order never changes. */
export function LanguageChoice({ label, onChosen }: { label?: string; onChosen?: (l: Lang) => void }) {
  const { language, setLanguage } = useSettings();
  return (
    <Segments<Lang>
      label={label}
      value={language}
      onChange={(l) => {
        setLanguage(l);
        onChosen?.(l);
      }}
      choices={[
        { value: "en", label: "English", raw: true },
        { value: "ar", label: "العربية", raw: true },
      ]}
    />
  );
}

export function LookChoice() {
  const { t } = useTranslation();
  const { theme, setTheme } = useSettings();
  return (
    <Segments<ThemeChoice>
      label={t("account.look")}
      value={theme}
      onChange={setTheme}
      choices={[
        { value: "light", label: t("account.lookLight") },
        { value: "dark", label: t("account.lookDark") },
        { value: "system", label: t("account.lookSystem") },
      ]}
    />
  );
}
