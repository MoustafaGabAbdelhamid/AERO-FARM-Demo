// Login: the username and password the admin gave you. Works on any phone; you stay logged in.
// Usernames and passwords are in English letters, so the two boxes always read from left to right.
import { Image, type ImageStyle } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Icon } from "@/components/Icon";
import { Banner } from "@/components/Label";
import { OtherLanguage } from "@/components/SettingsChoices";
import { mapStyle, radius, space, touch } from "@/constants/theme";
import { useAuth, type LoginError } from "./authStore";
import { useWide } from "@/lib/useWide";
import { useColors } from "@/lib/settings";


export function LoginScreen() {
  const colors = useColors();
  const { t } = useTranslation();
  const { signIn, lostProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const wide = useWide();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false); // after the first try, an empty box says what is missing
  const [failed, setError] = useState<LoginError | null>(null);
  const error = failed ?? (lostProfile ? "no_profile" : null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    if (busy) return;
    setTried(true);
    setError(null);
    if (!username || !password) return;
    setBusy(true);
    const result = await signIn(username, password);
    setBusy(false);
    if (result) setError(result);
    // On success the app switches to the home page by itself.
  };

  const form = (
    <>
      <AppText variant="title" accessibilityRole="header">
        {t("login.title")}
      </AppText>
      {error ? <Banner tone={error === "offline" ? "warning" : "danger"} icon={error === "offline" ? "offline" : "stressed"} title={t(`login.error.${error}`)} /> : null}
      <TextField
        label={t("login.username")}
        error={tried && !username ? t("login.missing.username") : null}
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
        ltr
      />
      <TextField
        ref={passwordRef}
        label={t("login.password")}
        error={tried && !password ? t("login.missing.password") : null}
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
        onSubmitEditing={() => void submit()}
        returnKeyType="go"
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        textContentType="password"
        maxLength={72}
        ltr
        end={
          <IconButton
            icon={showPassword ? "eyeOff" : "eye"}
            label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
            color={colors.textSecondary}
            onPress={() => setShowPassword((v) => !v)}
          />
        }
      />
      <ButtonRow>
        <Button label={busy ? t("top.loading") : t("login.submit")} onPress={() => void submit()} disabled={busy} />
      </ButtonRow>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Icon name="help" size={24} color={colors.textSecondary} />
        <AppText variant="secondary" style={{ flex: 1 }}>
          {t("login.help")}
        </AppText>
      </View>
    </>
  );
  const logo = (color: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
      <Image source={require("../../../assets/images/icon.png")} style={{ width: 36, height: 36, borderRadius: radius.chip }} />
      <AppText variant="bodyStrong" color={color} raw>
        AERO-FARM
      </AppText>
    </View>
  );
  // A made-up farm, drawn for this page.
  const picture = (style: ImageStyle) => <Image source={require("../../../assets/images/farm-from-above.jpg")} contentFit="cover" accessibilityLabel={t("login.picture")} style={style} />;

  // On a computer: the form beside the picture.
  if (wide)
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.page }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.xxl, paddingTop: space.xl }}>
            {logo(colors.text)}
            <OtherLanguage color={colors.brand} fill={colors.card} />
          </View>
          <FormScroll contentContainerStyle={{ flexGrow: 1, justifyContent: "center", width: "100%", maxWidth: 440, alignSelf: "center", padding: space.xl, gap: space.lg }}>{form}</FormScroll>
        </View>
        {picture({ flex: 1, height: "100%" })}
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <StatusBar style="light" />
      {/* The keyboard moves the page up; it can be scrolled, and a swipe down hides the keyboard. */}
      <FormScroll contentContainerStyle={{ flexGrow: 1 }}>
        {picture({ width: "100%", height: Math.max(130 + insets.top, height * (error ? 0.22 : 0.3)) })}
        <View style={{ position: "absolute", top: insets.top + space.md, start: space.lg, end: space.lg, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View style={{ minHeight: touch.small, justifyContent: "center", paddingHorizontal: space.sm, borderRadius: radius.card, backgroundColor: mapStyle.tag }}>{logo(mapStyle.tagText)}</View>
          <OtherLanguage color={mapStyle.tagText} fill={mapStyle.tag} />
        </View>

        <View
          style={{
            flexGrow: 1,
            width: "100%",
            maxWidth: 480,
            alignSelf: "center",
            marginTop: -24,
            padding: 20,
            paddingBottom: space.xl + insets.bottom,
            gap: space.lg,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            backgroundColor: colors.page,
          }}
        >
          {form}
        </View>
      </FormScroll>
    </View>
  );
}
