import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";

import { useOnline } from "./offline/online";

// Expo Go brings Google's map with its own key. Our installed app has it only when it was
// built with a key (app.config.js says so; Expo leaves the key itself out of what the app can read).
const hasGoogle = Constants.executionEnvironment === ExecutionEnvironment.StoreClient || Constants.expoConfig?.extra?.hasGoogleMap === true;

/** Android draws our own map without internet, and always when there is no Google key. */
export function useOwnMap(): boolean {
  const online = useOnline();
  return Platform.OS === "android" && (!online || !hasGoogle);
}
