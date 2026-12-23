// Login: the username and password the admin gave you. Works on any phone; you stay logged in.
// The language can be chosen here, before logging in. Usernames and passwords are in English
// letters, so the two boxes always read from left to right, also in Arabic.
import { useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { ChoiceChips } from "@/components/Form";
import { Icon } from "@/components/Icon";
import { colors, fonts, radius, space, touch } from "@/constants/theme";
import { useSettings } from "@/lib/settings";
import { useAuth, type LoginError } from "./authStore";

export function LoginScreen() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const { language, setLanguage } = useSettings();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const complete = username.trim().length >= 3 && password.length >= 6;

  const submit = async () => {
    if (!complete || busy) return;
    setBusy(true);
    setError(null);
    const result = await signIn(username, password);
    setBusy(false);
    if (result) setError(result);
    // On success the app switches to the home screen by itself.
  };

  const inputStyle = {
    minHeight: touch.min + 8,
    paddingHorizontal: space.lg,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: error ? colors.warningText : colors.border,
    backgroundColor: colors.card,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 18,
    direction: "ltr",
    textAlign: "left",
    writingDirection: "ltr",
  } as const;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.page }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, justifyContent: "center", padding: space.xl, gap: space.xl }}
      >
        <View style={{ alignItems: "center" }}>
          <ChoiceChips
            value={language}
            onChange={setLanguage}
            choices={[
              { value: "ar", label: "العربية", raw: true },
              { value: "en", label: "English", raw: true },
            ]}
          />
        </View>

        <View style={{ gap: space.sm }}>
          <AppText variant="title" accessibilityRole="header">
            {t("login.title")}
          </AppText>
          <AppText variant="body">{t("login.explain")}</AppText>
        </View>

        <View style={{ gap: space.sm }}>
          <AppText variant="bodyStrong">{t("login.username")}</AppText>
          <TextInput
            value={username}
            onChangeText={(v) => {
              setUsername(v.replace(/\s/g, "").toLowerCase());
              setError(null);
            }}
            onSubmitEditing={() => passwordRef.current?.focus()}
            returnKeyType="next"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            maxLength={30}
            accessibilityLabel={t("login.username")}
            style={inputStyle}
          />

          <AppText variant="bodyStrong" style={{ marginTop: space.sm }}>
            {t("login.password")}
          </AppText>
          <View style={{ justifyContent: "center", direction: "ltr" }}>
            <TextInput
              ref={passwordRef}
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setError(null);
              }}
              onSubmitEditing={submit}
              returnKeyType="go"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              maxLength={72}
              accessibilityLabel={t("login.password")}
              style={[inputStyle, { paddingRight: touch.min + space.sm }]}
            />
            <Pressable
              onPress={() => setShowPassword((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? t("login.hidePassword") : t("login.showPassword")}
              hitSlop={8}
              style={{ position: "absolute", right: space.xs, width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center" }}
            >
              <Icon name={showPassword ? "eyeOff" : "eye"} size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          {error ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
              <Icon name="critical" size={20} color={colors.warningText} />
              <AppText variant="secondary" color={colors.warningText} style={{ flex: 1 }}>
                {t(`login.error.${error}`)}
              </AppText>
            </View>
          ) : null}
        </View>

        <View style={{ flexDirection: "row", opacity: complete ? 1 : 0.5 }}>
          {busy ? (
            <View style={{ flex: 1, minHeight: touch.min + 4, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color={colors.brand} />
            </View>
          ) : (
            <Button label={t("login.submit")} icon="forward" onPress={submit} />
          )}
        </View>

        <AppText variant="caption">{t("login.forgot")}</AppText>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
