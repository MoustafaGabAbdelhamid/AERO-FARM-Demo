// All text in the app goes through this, so the font, sizes and font-scaling cap are applied everywhere.
import { Children, type ComponentRef, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Platform, StyleSheet, Text, type TextProps } from "react-native";

import { fonts, fontSize, lineHeight, maxFontScale } from "@/constants/theme";
import { shown } from "@/lib/names";
import { useColors } from "@/lib/settings";
import { useWide } from "@/lib/useWide";

type Variant = "title" | "section" | "body" | "bodyStrong" | "secondary" | "caption" | "small";

// The colour is a palette name, looked up while drawing, so light / dark mode applies.
const VARIANTS: Record<Variant, { size: number; font: string; color: "text" | "textSecondary" }> = {
  title: { size: fontSize.title, font: fonts.semibold, color: "text" },
  section: { size: fontSize.section, font: fonts.semibold, color: "text" },
  body: { size: fontSize.body, font: fonts.regular, color: "text" },
  bodyStrong: { size: fontSize.body, font: fonts.semibold, color: "text" },
  secondary: { size: fontSize.min, font: fonts.regular, color: "textSecondary" },
  caption: { size: fontSize.caption, font: fonts.regular, color: "textSecondary" },
  small: { size: fontSize.small, font: fonts.regular, color: "textSecondary" },
};

// A computer is read from a desk, and shows more at once.
const WIDE_SIZE: Record<Variant, number> = { title: 27, section: 17, body: 15, bodyStrong: 15, secondary: 14, caption: 13, small: 13 };

// raw: show the text exactly as given (no Arabic digits, no English names), e.g. the word "العربية"
// on the language button, which must read the same in both languages.
type Props = TextProps & { variant?: Variant; color?: string; raw?: boolean; ref?: Ref<ComponentRef<typeof Text>> };

// An invisible right-to-left mark: a line that starts with an English name (a farm called
// "Al-Amal Farm · 12 قطعة") would otherwise be read left-to-right, putting the parts in the wrong order.
const RLM = "\u200F";

// Arabic: Arabic digits. English: names typed in Arabic given in English letters.
const localise = (children: ReactNode) =>
  Children.map(children, (c) => (typeof c === "string" || typeof c === "number" ? shown(String(c)) : c));

export function AppText({ variant = "body", color, style, children, raw, ...rest }: Props) {
  const colors = useColors();
  const v = VARIANTS[variant];
  const { i18n } = useTranslation();
  const rtl = i18n.language === "ar";
  const plain = useWide() ? WIDE_SIZE[variant] : v.size;
  const size = StyleSheet.flatten(style)?.fontSize ?? plain;
  return (
    <Text
      maxFontSizeMultiplier={maxFontScale}
      style={[
        {
          fontFamily: v.font,
          fontSize: plain,
          lineHeight: lineHeight(size, rtl),
          ...(rtl && size >= 22 ? { paddingBottom: 4 } : null), // the tail of a last ع or ج
          color: color ?? colors[v.color],
          // Phones: no alignment given = the start side of the screen's direction (right in Arabic).
          // ("right" would be wrong there: in a right-to-left screen the phone swaps left and right.)
          // The web doesn't swap, so it is told the side.
          textAlign: Platform.OS === "web" ? (rtl ? "right" : "left") : undefined,
          writingDirection: rtl ? "rtl" : "ltr",
        },
        style,
      ]}
      {...rest}
    >
      {rtl && children != null ? (
        <>
          {RLM}
          {raw ? children : localise(children)}
        </>
      ) : raw ? (
        children
      ) : (
        localise(children)
      )}
    </Text>
  );
}
