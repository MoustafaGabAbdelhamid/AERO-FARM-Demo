// "Are you sure?" that works on phones (a dialog) and on the web (the browser's confirm box).
import { Alert, Platform } from "react-native";

import { shown } from "./names";

export function confirmAction(rawTitle: string, rawMessage: string, yes: string, no: string, onYes: () => void) {
  const title = shown(rawTitle);
  const message = shown(rawMessage);
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [
    { text: no, style: "cancel" },
    { text: yes, style: "destructive", onPress: onYes },
  ]);
}

/** A plain message with one OK button. */
export function showMessage(rawTitle: string, rawMessage: string) {
  const title = shown(rawTitle);
  const message = shown(rawMessage);
  if (Platform.OS === "web") {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}
