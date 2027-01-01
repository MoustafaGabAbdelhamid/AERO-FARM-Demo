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
import { focusManager, MutationCache, QueryCache, QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { configureReanimatedLogger, ReanimatedLogLevel } from "react-native-reanimated";

import { Button, ButtonRow, IconButton } from "@/components/Button";
import { FullPage } from "@/components/FullPage";
import { LoadingScreen } from "@/components/Motion";
import { Banner } from "@/components/Label";
import { OfflineLine, useOfflineLine } from "@/components/OfflineLine";
import { PopupHost, showToast } from "@/components/Popup";
import { PushAsk } from "@/components/PushAsk";
import { SideMenu } from "@/components/SideMenu";
import { TopBar } from "@/components/TopBar";
import { WebOffline } from "@/components/WebOffline";
import { UpdateNeeded } from "@/components/UpdateNeeded";
import { fonts } from "@/constants/theme";
import { AuthProvider, useAuth } from "@/features/auth/authStore";
import { ChooseFirstPassword, Welcome } from "@/features/auth/FirstSteps";
import { ApiError, isOffline, whenItNeedsInternet, whenTooOld } from "@/lib/api";
import i18n from "@/lib/i18n";
import { onAlertTapped } from "@/lib/push";
import { isMissingPage, loadAgain } from "@/lib/missingPage";
import { reportError, watchErrors } from "@/lib/report";
import { OFFLINE } from "@/lib/offline/mode";
import { flush, outbox, useOutbox } from "@/lib/offline/outbox";
import { safe } from "@/lib/offline/safe";
import { useLocked, useOffline } from "@/lib/offline/useOffline";
import { FADE_MS, SettingsProvider, useColors, useSettings } from "@/lib/settings";
import { useWide } from "@/lib/useWide";

// The drag-up panel library (@gorhom/bottom-sheet 5.2.14, the newest) makes Reanimated print the same
// harmless warning over and over. Show only its errors.
configureReanimatedLogger({ level: ReanimatedLogLevel.error });

SplashScreen.preventAutoHideAsync();

watchErrors();

// Data is loaded again each time the app comes back to the front.
AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (e, query) => {
      // Without internet, what is on the page stays: the line at the top says how old it is.
      if (isOffline(e) && query.state.data !== undefined) query.setState({ status: "success", error: null });
      else reportError(e, String(query.queryKey[0]));
    },
  }),
  mutationCache: new MutationCache({ onError: (e) => reportError(e, "change") }),
  defaultOptions: {
    // Without internet, "Try again" is on the screen after about four seconds.
    queries: { retry: (times, e) => times < (isOffline(e) ? 2 : 1) && !(e instanceof ApiError && e.status >= 400 && e.status < 500), retryDelay: (times) => 1000 * (times + 1) },
  },
});

/** A page that breaks shows this instead of a white screen. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const { t } = useTranslation();
  const missing = isMissingPage(error);
  useEffect(() => (missing ? loadAgain() : reportError(error, "page")), [error, missing]);
  if (missing) return <FullPage icon="offline" tone="warning" title={t("offline.page")} body={t("offline.pageBody")}><Button label={t("common.retry")} onPress={() => window.location.reload()} inline /></FullPage>;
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
  const { dark, rtl, faded } = useSettings();
  const wide = useWide();
  const [tooOld, setTooOld] = useState(false);
  const [skipWelcome, setSkipWelcome] = useState(false);
  useEffect(() => whenTooOld(() => setTooOld(true)), []);
  useOpenAlertsFromPush();
  useOffline();
  const locked = useLocked();
  const line = useOfflineLine();
  const insets = useSafeAreaInsets();
  useEffect(() => whenItNeedsInternet(() => OFFLINE && showToast({ text: i18n.t("offline.needsInternet") })), []);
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
        {/* Out of sight while the language or the look changes, then back: a soft fade. */}
        <Animated.View style={{ flex: 1, opacity: faded ? 0 : 1, transitionProperty: "opacity", transitionDuration: FADE_MS }}>
        {waiting ? (
          <LoadingScreen />
        ) : switchedOff ? (
          <SwitchedOff />
        ) : locked && loggedIn ? (
          <Locked />
        ) : tooOld ? (
          <UpdateNeeded onClose={() => setTooOld(false)} />
        ) : loggedIn && profile?.must_choose_password ? (
          <ChooseFirstPassword />
        ) : loggedIn && profile && !profile.seen_welcome && !skipWelcome ? (
          <Welcome role={profile.role} onSkip={() => setSkipWelcome(true)} />
        ) : (
          <View style={{ flex: 1, flexDirection: "row" }}>
            {wide && loggedIn ? <SideMenu /> : null}
            <View style={{ flex: 1 }}>
              {loggedIn && !OFFLINE ? <WebOffline /> : null}
              {loggedIn ? <OfflineLine /> : null}
              {loggedIn ? <PushAsk /> : null}
              {/* The line covers the place of the phone's clock, so the pages under it needn't. */}
              <SafeAreaInsetsContext.Provider value={line ? { ...insets, top: 0 } : insets}>
                <AppStack loggedIn={loggedIn} isAdmin={isAdmin} rtl={rtl} dark={dark} />
              </SafeAreaInsetsContext.Provider>
            </View>
          </View>
        )}
        </Animated.View>
        <PopupHost />
      </View>
    </LocaleProvider>
  );
}

/** No contact for 30 days: the saved farms are shown again after the next contact. */
function Locked() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const unsent = useOutbox().filter((c) => c.state !== "kept").length;
  return (
    <FullPage icon="key" tone="warning" title={t("locked.title")} body={t("locked.body")}>
      {unsent > 0 ? <Banner tone="success" title={t("locked.safe", { count: unsent })} body={t("locked.safeBody")} /> : null}
      <Button label={t("locked.connect")} onPress={() => void queryClient.refetchQueries({ queryKey: ["profile"] })} inline />
    </FullPage>
  );
}

/**
 * The admin switched this person off: one page says so, at every start. What they had not sent yet goes to the
 * server once; then their saved farms leave the phone.
 */
function SwitchedOff() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  useEffect(() => {
    if (!OFFLINE) return;
    void flush().then(async () => {
      if (outbox.list().some((c) => c.state === "waiting")) return;
      for (const name of safe.names("copy.")) if (!name.includes("profile")) await safe.remove(name);
    });
  }, []);
  return (
    <FullPage icon="off" tone="warning" title={t("off.title")} body={t("off.body")}>
      <ButtonRow>
        <Button label={t("account.signOut")} icon="logOut" kind="secondary" onPress={() => void signOut()} />
      </ButtonRow>
    </FullPage>
  );
}

// Tapping a message opens what it is about.
function useOpenAlertsFromPush() {
  const router = useRouter();
  useEffect(
    () =>
      onAlertTapped(({ screen, id }) => {
        if (screen === "alerts") router.push("/alerts");
        else if (screen === "request" && id) router.push({ pathname: "/inspect/[id]", params: { id } });
        else router.navigate("/");
      }),
    [router],
  );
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
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const wide = useWide();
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
        screenOptions={({ navigation }) => ({
          // On a computer, one slim bar is on top of every page.
          ...(wide && loggedIn ? { header: ({ options }: { options: { title?: string } }) => <TopBar title={options.title} under /> } : null),
          // A page opened from a link has nothing behind it: its arrow leads home.
          ...(navigation.canGoBack() ? null : { headerLeft: () => <IconButton icon="back" label={t("common.goBack")} color={colors.brand} onPress={() => router.replace("/")} /> }),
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
        })}
      >
        <Stack.Protected guard={loggedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "AERO-FARM", animation: "fade" }} />
          <Stack.Screen name="farm" />
          <Stack.Screen name="field/[id]" />
          <Stack.Screen name="history" />
          <Stack.Screen name="suggest" />
          <Stack.Screen name="share" />
          <Stack.Screen name="waiting" />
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
          <Stack.Screen name="admin/give/[id]" />
          <Stack.Screen name="admin/activity" options={{ title: wide ? t("activity.short") : t("activity.title") }} />
          <Stack.Screen name="admin/people" />
          <Stack.Screen name="admin/parcel" />
          <Stack.Screen name="admin/border" />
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
