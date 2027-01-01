// Small form pieces shared by the inspector and admin screens, in the app's look:
// big touch targets, a visible label above every input, no icon-only controls.
import { useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, Switch, TextInput, View, type TextInputProps } from "react-native";

import { fonts, fontSize, maxFontScale, radius, space, touch } from "@/constants/theme";
import { AppText } from "./AppText";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { useColors } from "@/lib/settings";

/** A text box with its name above it, and a hint or what is wrong under it. */
export function TextField({
  label,
  hint,
  error,
  icon,
  end,
  ltr,
  ref,
  ...input
}: { label: string; hint?: string; error?: string | null; icon?: IconName; end?: React.ReactNode; ltr?: boolean; ref?: React.Ref<ComponentRef<typeof TextInput>> } & TextInputProps) {
  const colors = useColors();
  const { i18n } = useTranslation();
  const [focused, setFocused] = useState(false);
  const strong = !!error || focused;
  return (
    <View style={{ gap: 6 }}>
      <AppText variant="bodyStrong">{label}</AppText>
      {/* ltr: usernames, passwords and numbers read from the left in both languages, and what ends the box
          (the eye) stays on the right. */}
      <View
        {...(ltr && Platform.OS === "web" ? ({ dir: "ltr" } as object) : null)}
        style={{
          direction: ltr ? "ltr" : undefined,
          minHeight: touch.min + 4,
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
          paddingHorizontal: strong ? 13 : 14,
          borderRadius: radius.card,
          borderWidth: strong ? 2 : 1.5,
          borderColor: error ? colors.dangerText : focused ? colors.brand : colors.fieldBorder,
          backgroundColor: colors.card,
        }}
      >
        {icon ? <Icon name={icon} size={22} color={colors.textSecondary} /> : null}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors.textSecondary}
          maxFontSizeMultiplier={maxFontScale}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[
            {
              flex: 1,
              minHeight: touch.min,
              paddingVertical: input.multiline ? space.md : 0,
              paddingHorizontal: 0,
              fontFamily: fonts.regular,
              fontSize: fontSize.body,
              color: colors.text,
              textAlignVertical: input.multiline ? "top" : "center",
              // Phones follow the screen's direction (see AppText); the web is told the side.
              textAlign: Platform.OS === "web" ? (i18n.language === "ar" ? "right" : "left") : undefined,
              writingDirection: i18n.language === "ar" ? "rtl" : "ltr",
            },
            Platform.OS === "web" ? { outlineStyle: "none" as never } : null, // the box shows it
            input.multiline ? { minHeight: 96 } : null,
            ltr ? { direction: "ltr", textAlign: "left", writingDirection: "ltr" } : null,
            input.style,
          ]}
        />
        {end}
      </View>
      {error ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: 6 }}>
          <Icon name="stressed" size={20} color={colors.dangerText} />
          <AppText variant="caption" color={colors.dangerText} style={{ flex: 1, fontFamily: fonts.semibold }}>
            {error}
          </AppText>
        </View>
      ) : hint ? (
        <AppText variant="caption">{hint}</AppText>
      ) : null}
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
    <TextField
      label={t("admin.englishName")}
      hint={t("admin.englishNameHint")}
      value={value}
      onChangeText={onChangeText}
      maxLength={120}
      autoCapitalize="words"
      style={{ direction: "ltr", textAlign: "left", writingDirection: "ltr" }}
    />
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
  const colors = useColors();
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
                borderRadius: 10,
                borderWidth: 1.5,
                borderColor: on ? (c.color ?? colors.brand) : colors.border,
                backgroundColor: on ? (c.color ? colors.selectedTint : colors.brand) : colors.card,
              }}
            >
              <AppText variant={on ? "bodyStrong" : "body"} color={on ? (c.color ?? colors.onBrand) : colors.text} raw={c.raw}>
                {c.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** One of two to four things: a row with the chosen one marked. */
/** fixed: the choices keep their places, the first on the left, also in Arabic. */
export function Segments<T extends string | number>({ label, choices, value, onChange, fixed }: { label?: string; choices: Choice<T>[]; value: T; onChange: (v: T) => void; fixed?: boolean }) {
  const colors = useColors();
  return (
    <View style={{ gap: 6 }}>
      {label ? <AppText variant="bodyStrong">{label}</AppText> : null}
      <View accessibilityRole="radiogroup" {...(fixed && Platform.OS === "web" ? ({ dir: "ltr" } as object) : null)} style={{ direction: fixed ? "ltr" : undefined, flexDirection: "row", flexWrap: "wrap", gap: 4, padding: 4, borderRadius: radius.card, backgroundColor: colors.sunk }}>
        {choices.map((c) => {
          const on = c.value === value;
          return (
            <Pressable
              key={String(c.value)}
              onPress={() => onChange(c.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={{
                flexGrow: 1, // large text on a small phone: a choice goes to the next line, never a part of a word
                maxWidth: "100%",
                minHeight: touch.small,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: space.sm,
                borderRadius: 9,
                backgroundColor: on ? colors.chosen : "transparent",
              }}
            >
              <AppText variant="secondary" color={on ? colors.brand : colors.textSecondary} raw={c.raw} style={{ fontFamily: fonts.semibold, textAlign: "center" }}>
                {c.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A small number with − and +. */
export function Stepper({ value, min, max, onChange, fewer, more }: { value: number; min: number; max: number; onChange: (v: number) => void; fewer: string; more: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
      <IconButton icon="minus" label={fewer} fill={colors.sunk} size={20} color={value > min ? colors.text : colors.border} onPress={() => value > min && onChange(value - 1)} />
      <AppText variant="section" style={{ minWidth: 32, textAlign: "center" }}>
        {value}
      </AppText>
      <IconButton icon="add" label={more} fill={colors.sunk} size={20} color={value < max ? colors.text : colors.border} onPress={() => value < max && onChange(value + 1)} />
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
  const colors = useColors();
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
                borderRadius: 10,
                borderWidth: 1.5,
                borderColor: on ? colors.brand : colors.border,
                backgroundColor: on ? colors.selectedTint : colors.card,
              }}
            >
              {on ? <Icon name="gotIt" size={16} color={colors.brand} weight="bold" /> : null}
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
  const colors = useColors();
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
      {/* The browser draws the dot from the left in both languages, and needs its colour by another name. */}
      <View {...(Platform.OS === "web" ? ({ dir: "ltr" } as object) : null)} style={Platform.OS === "web" ? { direction: "ltr" } : null}>
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: colors.brand, false: colors.fieldBorder }}
          thumbColor={Platform.OS === "ios" ? undefined : value ? colors.onBrand : colors.card}
          {...(Platform.OS === "web" ? { activeThumbColor: colors.onBrand } : null)}
        />
      </View>
    </Pressable>
  );
}
