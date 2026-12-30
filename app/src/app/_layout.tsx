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
import { focusManager, MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { configureReanimatedLogger, ReanimatedLogLevel } from "react-native-reanimated";

import { Button, ButtonRow } from "@/components/Button";
import { FullPage } from "@/components/FullPage";
import { LoadingScreen } from "@/components/Motion";
import { PopupHost } from "@/components/Popup";
import { SideMenu } from "@/components/SideMenu";
import { WebOffline } from "@/components/WebOffline";
import { UpdateNeeded } from "@/components/UpdateNeeded";
import { colors, fonts } from "@/constants/theme";
import { AuthProvider, useAuth } from "@/features/auth/authStore";
import { ChooseFirstPassword, Welcome } from "@/features/auth/FirstSteps";
import { ApiError, isOffline, whenTooOld } from "@/lib/api";
import "@/lib/i18n";
import { onAlertTapped } from "@/lib/push";
import { reportError, watchErrors } from "@/lib/report";
import { SettingsProvider, useSettings } from "@/lib/settings";
import { useWide } from "@/lib/useWide";

// The drag-up panel library (@gorhom/bottom-sheet 5.2.14, the newest) makes Reanimated print the same
// harmless warning over and over. Show only its errors.
configureReanimatedLogger({ level: ReanimatedLogLevel.error });

SplashScreen.preventAutoHideAsync();

watchErrors();

// Data is loaded again each time the app comes back to the front.
AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (e, query) => reportError(e, String(query.queryKey[0])) }),
  mutationCache: new MutationCache({ onError: (e) => reportError(e, "change") }),
  defaultOptions: {
    // Without internet, "Try again" is on the screen after about four seconds.
    queries: { retry: (times, e) => times < (isOffline(e) ? 2 : 1) && !(e instanceof ApiError && e.status >= 400 && e.status < 500), retryDelay: (times) => 1000 * (times + 1) },
  },
});

/** A page that breaks shows this instead of a white screen. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const { t } = useTranslation();
  useEffect(() => reportError(error, "page"), [error]);
  return (
    <FullPage icon="notFound" tone="warning" title={t("broken.title")} body={t("broken.body")}>
      <Button label={t("common.retry")} onPress={() => void retry()} inline />
    </FullPage>
  );
}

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
  const wide = useWide();
  const [tooOld, setTooOld] = useState(false);
  const [skipWelcome, setSkipWelcome] = useState(false);
  useEffect(() => whenTooOld(() => setTooOld(true)), []);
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
  const switchedOff = loggedIn && profile?.is_active === false;
  // Arabic: the whole app is laid out right to left from this top view down.
  return (
    <LocaleProvider direction={rtl ? "rtl" : "ltr"}>
      {/* dir: in the browser, "start" and "end" are turned into left and right with it. */}
      <View {...(Platform.OS === "web" ? ({ dir: rtl ? "rtl" : "ltr" } as object) : null)} style={{ flex: 1, direction: rtl ? "rtl" : "ltr" }}>
        <StatusBar style={dark ? "light" : "dark"} />
        {/* Drawn again from the start after a light/dark change (key), so every screen and its
            header take the new colours: the colours are read once per drawing. */}
        {waiting ? (
          <LoadingScreen />
        ) : switchedOff ? (
          <SwitchedOff />
        ) : tooOld ? (
          <UpdateNeeded onClose={() => setTooOld(false)} />
        ) : loggedIn && profile?.must_choose_password ? (
          <ChooseFirstPassword key={version} />
        ) : loggedIn && profile && !profile.seen_welcome && !skipWelcome ? (
          <Welcome key={version} role={profile.role} onSkip={() => setSkipWelcome(true)} />
        ) : (
          <View key={version} style={{ flex: 1, flexDirection: "row" }}>
            {wide && loggedIn ? <SideMenu /> : null}
            <View style={{ flex: 1 }}>
              {loggedIn ? <WebOffline /> : null}
              <AppStack loggedIn={loggedIn} isAdmin={isAdmin} rtl={rtl} dark={dark} />
            </View>
          </View>
        )}
        <PopupHost />
      </View>
    </LocaleProvider>
  );
}

/** The admin switched this person off: one page says so, at every start. */
function SwitchedOff() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  return (
    <FullPage icon="off" tone="warning" title={t("off.title")} body={t("off.body")}>
      <ButtonRow>
        <Button label={t("account.signOut")} icon="logOut" kind="secondary" onPress={() => void signOut()} />
      </ButtonRow>
    </FullPage>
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
          <Stack.Screen name="suggest" />
          <Stack.Screen name="approved/[id]" />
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
          <Stack.Screen name="admin/request/[id]" />
          <Stack.Screen name="admin/accept/[id]" />
          <Stack.Screen name="admin/ask" />
          <Stack.Screen name="admin/activity" options={{ title: t("activity.title") }} />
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
