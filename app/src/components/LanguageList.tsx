// Choose the app's language from a list: a button with the current language; tapping it opens the
// list right under it. Each language is named in its own words, the same in both languages.
import { useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, View } from "react-native";

import { colors, radius, space, touch } from "@/constants/theme";
import type { Lang } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { AppText } from "./AppText";
import { Icon } from "./Icon";

const LANGUAGES: { value: Lang; label: string }[] = [
  { value: "ar", label: "العربية" },
  { value: "en", label: "English" },
];
const WIDTH = 168;

export function LanguageList() {
  const { t } = useTranslation();
  const { language, setLanguage, rtl } = useSettings();
  const button = useRef<ComponentRef<typeof View>>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null); // where the list opens; null = closed

  const open = () => button.current?.measureInWindow((x, y, _w, h) => setAt({ x, y: y + h + space.xs }));
  const pick = (l: Lang) => {
    setAt(null);
    setLanguage(l);
  };

  return (
    <>
      <View ref={button} collapsable={false}>
        <Pressable
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={`${t("account.language")}: ${LANGUAGES.find((l) => l.value === language)?.label}`}
          accessibilityState={{ expanded: at !== null }}
          style={({ pressed }) => ({
            width: WIDTH,
            minHeight: touch.min,
            flexDirection: "row",
            alignItems: "center",
            gap: space.sm,
            paddingHorizontal: space.md,
            borderRadius: radius.card,
            borderWidth: 2,
            borderColor: at ? colors.brand : colors.border,
            backgroundColor: pressed ? colors.pressed : colors.card,
          })}
        >
          <Icon name="language" size={22} color={colors.brand} />
          <AppText variant="bodyStrong" raw style={{ flex: 1 }}>
            {LANGUAGES.find((l) => l.value === language)?.label}
          </AppText>
          <Icon name={at ? "more" : "openList"} size={16} color={colors.textSecondary} weight="bold" />
        </Pressable>
      </View>

      <Modal visible={at !== null} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setAt(null)}>
        {/* A tap anywhere else closes the list. */}
        <Pressable style={{ flex: 1 }} onPress={() => setAt(null)} accessibilityLabel={t("common.close")}>
          <View
            accessibilityRole="menu"
            style={{
              position: "absolute",
              left: at?.x ?? 0,
              top: at?.y ?? 0,
              width: WIDTH,
              direction: rtl ? "rtl" : "ltr",
              overflow: "hidden",
              borderRadius: radius.card,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              boxShadow: "0 6px 20px rgba(0, 0, 0, 0.25)",
            }}
          >
            {LANGUAGES.map((l, i) => {
              const on = l.value === language;
              return (
                <Pressable
                  key={l.value}
                  onPress={() => pick(l.value)}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: on }}
                  style={({ pressed }) => ({
                    minHeight: touch.min + 4,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.sm,
                    paddingHorizontal: space.md,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: colors.border,
                    backgroundColor: pressed ? colors.pressed : on ? colors.selectedTint : "transparent",
                  })}
                >
                  <AppText variant={on ? "bodyStrong" : "body"} raw style={{ flex: 1 }}>
                    {l.label}
                  </AppText>
                  {on ? <Icon name="gotIt" size={20} color={colors.brand} weight="bold" /> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}
