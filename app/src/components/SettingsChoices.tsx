// The app's language and its look, each as one row with the chosen one marked.
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";

import { radius, space, touch } from "@/constants/theme";

import type { Lang } from "@/lib/i18n";
import { useSettings, type ThemeChoice } from "@/lib/settings";
import { AppText } from "./AppText";
import { Segments } from "./Form";
import { Icon } from "./Icon";

/** Each language is named in its own words, and keeps its place: English left, Arabic right. */
export function LanguageChoice({ label, onChosen }: { label?: string; onChosen?: (l: Lang) => void }) {
  const { language, setLanguage } = useSettings();
  return (
    <Segments<Lang>
      fixed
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

/** A small button with only the other language, for the login page. */
export function OtherLanguage({ color, fill, onChosen }: { color: string; fill: string; onChosen?: (l: Lang) => void }) {
  const { language, setLanguage } = useSettings();
  const other = language === "ar" ? "en" : "ar";
  return (
    <Pressable
      onPress={() => {
        setLanguage(other);
        onChosen?.(other);
      }}
      accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 7, minHeight: touch.small, paddingHorizontal: space.md, borderRadius: radius.card, backgroundColor: fill, opacity: pressed ? 0.7 : 1 })}
    >
      <Icon name="language" size={20} color={color} />
      <AppText variant="bodyStrong" color={color} raw>
        {other === "ar" ? "العربية" : "English"}
      </AppText>
    </Pressable>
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
