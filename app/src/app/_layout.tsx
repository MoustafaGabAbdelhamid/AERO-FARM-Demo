// Root of the app: loads the font, translations and the data cache, then shows the screens.
import { useFonts } from "expo-font";
import {
  DarkTheme,
  DefaultTheme,
  LocaleProvider,
  SplashScreen,
  Stack,
  ThemeProvider,
  useRouter,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { configureReanimatedLogger, ReanimatedLogLevel } from "react-native-reanimated";

import { LoadingScreen } from "@/components/Motion";
import { PopupHost } from "@/components/Popup";
import { colors, fonts } from "@/constants/theme";
import { AuthProvider, useAuth } from "@/features/auth/authStore";
import "@/lib/i18n";
import { onAlertTapped } from "@/lib/push";
import { SettingsProvider, useSettings } from "@/lib/settings";

// The drag-up panel library (@gorhom/bottom-sheet 5.2.14, the newest) makes Reanimated print the same
// harmless warning over and over. Show only its errors.
configureReanimatedLogger({ level: ReanimatedLogLevel.error });

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

export default function RootLayout() {
  // Fonts are bundled inside the app, so this works without internet.
  const [loaded, error] = useFonts({
    [fonts.regular]: require("@expo-google-fonts/readex-pro/400Regular/ReadexPro_400Regular.ttf"),
    [fonts.semibold]: require("@expo-google-fonts/readex-pro/600SemiBold/ReadexPro_600SemiBold.ttf"),
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <SettingsProvider>
          <AuthProvider>
            <Screens />
          </AuthProvider>
        </SettingsProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

// Logged out: only the login screen exists. Logged in: the app (and no login screen).
function Screens() {
  const { ready, session, profile, profileFailed } = useAuth();
  const { dark, rtl, version, consumeReturn } = useSettings();
  const router = useRouter();
  useOpenAlertsFromPush();
  // After a light/dark change the screens are drawn again from the start; go back to where it was changed.
  useEffect(() => {
    if (version === 0) return;
    const back = consumeReturn();
    if (back) setTimeout(() => router.navigate(back as "/account"), 0);
  }, [version, consumeReturn, router]);
  if (!ready) return null; // still reading the saved login from the phone
  const loggedIn = !!session;
  // Which pages exist depends on the role, so wait for it: otherwise a page opened by its address is lost.
  const waiting = loggedIn && !profile && !profileFailed;
  const isAdmin = loggedIn && profile?.role === "admin";
  // Arabic: the whole app is laid out right to left from this top view down.
  return (
    <LocaleProvider direction={rtl ? "rtl" : "ltr"}>
      <View style={{ flex: 1, direction: rtl ? "rtl" : "ltr" }}>
        <StatusBar style={dark ? "light" : "dark"} />
        {/* Drawn again from the start after a light/dark change (key), so every screen and its
            header take the new colours: the colours are read once per drawing. */}
        {waiting ? (
          <LoadingScreen />
        ) : (
          <AppStack
            key={version}
            loggedIn={loggedIn}
            isAdmin={isAdmin}
            rtl={rtl}
            dark={dark}
          />
        )}
        <PopupHost />
      </View>
    </LocaleProvider>
  );
}

// Tapping a push alert opens the Alerts tab.
function useOpenAlertsFromPush() {
  const router = useRouter();
  useEffect(() => onAlertTapped(() => router.push("/alerts")), [router]);
}

function AppStack({
  loggedIn,
  isAdmin,
  rtl,
  dark,
}: {
  loggedIn: boolean;
  isAdmin: boolean;
  rtl: boolean;
  dark: boolean;
}) {
  const { t } = useTranslation();
  // The navigation's own colours (behind and between screens) follow the app's palette too;
  // otherwise its light grey shows under short screens in dark mode.
  const base = dark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    dark,
    colors: {
      ...base.colors,
      background: colors.page,
      card: colors.page,
      text: colors.text,
      border: colors.border,
      primary: colors.brand,
    },
  };
  return (
    <ThemeProvider value={navTheme}>
      <Stack
        screenOptions={{
          // Until a screen knows its name (a farm, a parcel) its title is empty, never "field/[id]".
          title: "",
          // iPhones slide by themselves; Android gets the same slide, from the side the language reads.
          animation: Platform.OS === "android" ? (rtl ? "slide_from_left" : "slide_from_right") : "default",
          headerTintColor: colors.brand,
          headerTitleStyle: {
            fontFamily: fonts.semibold,
            color: colors.text,
          },
          headerStyle: { backgroundColor: colors.page },
          headerShadowVisible: false,
          // Each screen is its own native container, so each gets the direction too.
          contentStyle: {
            backgroundColor: colors.page,
            direction: rtl ? "rtl" : "ltr",
          },
          headerBackButtonDisplayMode: "minimal",
        }}
      >
        <Stack.Protected guard={loggedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "AERO-FARM", animation: "fade" }} />
          <Stack.Screen name="farm" />
          <Stack.Screen name="field/[id]" />
          <Stack.Screen name="history" />
          <Stack.Screen name="inspect/[id]" />
        </Stack.Protected>
        {/* The admin's management screens (the database also refuses everyone else). */}
        <Stack.Protected guard={isAdmin}>
          <Stack.Screen name="admin/farms" />
          <Stack.Screen name="admin/farm" />
          <Stack.Screen
            name="admin/import"
            options={{ title: t("admin.import.title") }}
          />
          <Stack.Screen name="admin/report/[id]" />
          <Stack.Screen name="admin/ask" />
          <Stack.Screen name="admin/people" />
          <Stack.Screen name="admin/parcel" />
          <Stack.Screen name="admin/person/new" />
          <Stack.Screen name="admin/person/[id]" />
          <Stack.Screen name="admin/photos" />
          <Stack.Screen
            name="admin/sensors"
            options={{ title: t("admin.sensors.title") }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!loggedIn}>
          <Stack.Screen name="login" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Screen name="+not-found" options={{ headerShown: false }} />
        <Stack.Screen name="_sitemap" options={{ headerShown: false }} />
      </Stack>
    </ThemeProvider>
  );
}
