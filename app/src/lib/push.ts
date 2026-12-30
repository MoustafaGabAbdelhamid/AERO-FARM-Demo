// Push alerts: after a farm owner logs in, ask the phone for permission and save its Expo push
// token in the backend, which sends a push when a new alert is made. Nothing happens on the web, in a simulator, or in builds without an
// EAS project id (Expo Go on Android cannot receive pushes since SDK 53): the Alerts tab
// still works there, only the phone notification is missing.
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

import { api } from "./api";
import i18n from "./i18n";

// Push works only in our own installed app. In Expo Go (and on the web) the push library is not
// even loaded: it can't work there and only prints warnings.
export const canPush = Platform.OS !== "web" && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

type PushLibrary = typeof import("expo-notifications");
let library: PushLibrary | null = null;
function push(): PushLibrary | null {
  if (!canPush) return null;
  if (!library) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only where it works
    library = require("expo-notifications") as PushLibrary;
    // Show alerts also while the app is open.
    library.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }
  return library;
}

export type Tapped = { screen?: string; id?: string };
/** Calls onOpen when the person taps a message. Answers how to stop listening. */
export function onAlertTapped(onOpen: (what: Tapped) => void): () => void {
  const sub = push()?.addNotificationResponseReceivedListener((response) => {
    onOpen(response.notification.request.content.data as Tapped);
  });
  return () => sub?.remove();
}

let savedToken: string | null = null;

/** May the app send messages? "ask": the phone hasn't asked yet. */
export async function pushState(): Promise<"on" | "off" | "ask" | "never"> {
  const Notifications = push();
  if (!Notifications || !Device.isDevice) return "never";
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  return status === "granted" ? "on" : canAskAgain ? "ask" : "off";
}

/** ask: also asks the phone for permission. The app has told why before that. */
export async function registerForPush({ ask = false } = {}): Promise<"saved" | "skipped" | "denied"> {
  const Notifications = push();
  if (!Notifications || !Device.isDevice) return "skipped";
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return "skipped";
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("alerts", {
        name: i18n.t("push.channel"),
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted" && ask) status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return "denied";
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.put("/push", { token, platform: Platform.OS === "ios" ? "ios" : "android" });
    savedToken = token;
    return "saved";
  } catch (e) {
    console.warn("Push alerts not set up:", e);
    return "skipped";
  }
}

/** On log out: this phone should stop getting the person's alerts. */
export async function forgetPushToken() {
  if (!savedToken) return;
  await api.remove("/push", { token: savedToken });
  savedToken = null;
}
