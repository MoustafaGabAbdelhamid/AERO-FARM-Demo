// Small form pieces shared by the inspector and admin screens, in the app's look:
// big touch targets, a visible label above every input, no icon-only controls.
import { useTranslation } from "react-i18next";
import { Platform, Pressable, Switch, TextInput, View, type TextInputProps } from "react-native";

import { colors, fonts, fontSize, maxFontScale, radius, space, touch } from "@/constants/theme";
import { AppText } from "./AppText";

export function Card({ children, borderColor }: { children: React.ReactNode; borderColor?: string }) {
  return (
    <View
      style={{
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: borderColor ? 2 : 1,
        borderColor: borderColor ?? colors.border,
        backgroundColor: colors.card,
      }}
    >
      {children}
    </View>
  );
}

export function TextField({ label, ...input }: { label: string } & TextInputProps) {
  const { i18n } = useTranslation();
  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="bodyStrong">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textSecondary}
        maxFontSizeMultiplier={maxFontScale}
        {...input}
        style={[
          {
            minHeight: touch.min,
            paddingHorizontal: space.md,
            paddingVertical: input.multiline ? space.sm : 0,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            fontFamily: fonts.regular,
            fontSize: fontSize.body,
            color: colors.text,
            textAlignVertical: input.multiline ? "top" : "center",
            // Phones follow the screen's direction (see AppText); the web is told the side.
            textAlign: Platform.OS === "web" ? (i18n.language === "ar" ? "right" : "left") : undefined,
            writingDirection: i18n.language === "ar" ? "rtl" : "ltr",
          },
          input.multiline ? { minHeight: 88 } : null,
          input.style,
        ]}
      />
    </View>
  );
}

/**
 * The English spelling of an Arabic name. The app fills it by itself (مزرعة الأمل -> Al-Amal Farm);
 * the admin only changes it when the guess is wrong. Always typed left-to-right.
 */
export function EnglishNameField({ value, onChangeText }: { value: string; onChangeText: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.xs }}>
      <TextField
        label={t("admin.englishName")}
        value={value}
        onChangeText={onChangeText}
        maxLength={120}
        autoCapitalize="words"
        style={{ direction: "ltr", textAlign: "left", writingDirection: "ltr" }}
      />
      <AppText variant="caption">{t("admin.englishNameHint")}</AppText>
    </View>
  );
}

export type Choice<T extends string | number> = { value: T; label: string; color?: string; raw?: boolean };

/** One choice from a few options, as big chips that wrap. */
export function ChoiceChips<T extends string | number>({
  label,
  choices,
  value,
  onChange,
}: {
  label?: string;
  choices: Choice<T>[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: space.xs }}>
      {label ? <AppText variant="bodyStrong">{label}</AppText> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityRole="radiogroup">
        {choices.map((c) => {
          const on = c.value === value;
          return (
            <Pressable
              key={String(c.value)}
              onPress={() => onChange(c.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={{
                minHeight: touch.min - 4,
                justifyContent: "center",
                paddingHorizontal: space.md,
                borderRadius: radius.pill,
                borderWidth: 2,
                borderColor: on ? (c.color ?? colors.brand) : colors.border,
                backgroundColor: on ? colors.selectedTint : colors.card,
              }}
            >
              <AppText variant={on ? "bodyStrong" : "body"} color={on ? (c.color ?? colors.brand) : colors.text} raw={c.raw}>
                {c.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Several choices at once, as chips with a tick; plus "Select all" / "Clear". */
export function CheckChips<T extends string | number>({
  label,
  choices,
  values,
  onChange,
  allLabel,
  noneLabel,
}: {
  label?: string;
  choices: Choice<T>[];
  values: T[];
  onChange: (v: T[]) => void;
  allLabel: string;
  noneLabel: string;
}) {
  const picked = new Set(values);
  const allOn = choices.length > 0 && choices.every((c) => picked.has(c.value));
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        {label ? (
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {label}
          </AppText>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <Pressable
          onPress={() => onChange(allOn ? [] : choices.map((c) => c.value))}
          accessibilityRole="button"
          style={{ minHeight: touch.min, justifyContent: "center", paddingHorizontal: space.sm }}
        >
          <AppText variant="bodyStrong" color={colors.brand}>
            {allOn ? noneLabel : allLabel}
          </AppText>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {choices.map((c) => {
          const on = picked.has(c.value);
          return (
            <Pressable
              key={String(c.value)}
              onPress={() => onChange(on ? values.filter((v) => v !== c.value) : [...values, c.value])}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={{
                minHeight: touch.min - 4,
                flexDirection: "row",
                alignItems: "center",
                gap: space.xs,
                paddingHorizontal: space.md,
                borderRadius: radius.pill,
                borderWidth: 2,
                borderColor: on ? colors.brand : colors.border,
                backgroundColor: on ? colors.selectedTint : colors.card,
              }}
            >
              {on ? <AppText variant="bodyStrong" color={colors.brand}>✓</AppText> : null}
              <AppText variant={on ? "bodyStrong" : "body"} color={on ? colors.brand : colors.text}>
                {c.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SwitchRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: touch.min }}
    >
      <AppText variant="body" style={{ flex: 1 }}>
        {label}
      </AppText>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.brand, false: colors.border }}
        thumbColor={Platform.OS === "android" ? colors.card : undefined}
      />
    </Pressable>
  );
}

/** A short coloured message: problems in the warning colour, success in green. */
export function Notice({ text, tone = "info" }: { text: string; tone?: "info" | "warning" | "success" }) {
  const color = tone === "warning" ? colors.warningText : tone === "success" ? colors.successText : colors.textSecondary;
  return (
    <View accessibilityLiveRegion="polite">
      <AppText variant="secondary" color={color}>
        {text}
      </AppText>
    </View>
  );
}
