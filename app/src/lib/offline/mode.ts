// Who works without internet: the Android app. iPhones stay online for now (they run in Expo Go), and so does
// the website. The tests switch it on in a browser to try it.
import { Platform } from "react-native";

export const OFFLINE = Platform.OS === "android" || process.env.EXPO_PUBLIC_OFFLINE === "on";
/** Half-made reports are kept on every phone. */
export const DRAFTS = Platform.OS !== "web" || process.env.EXPO_PUBLIC_OFFLINE === "on";
