// The line at the top of the phone app: "No internet · saved today, 8:10", and what waits to be sent.
import { usePathname, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { dayAndTime } from "@/lib/dates";
import { OFFLINE } from "@/lib/offline/mode";
import { lastContact, useOnline } from "@/lib/offline/online";
import { useOutbox } from "@/lib/offline/outbox";
import { AppText } from "./AppText";
import { Icon } from "./Icon";
import { useColors } from "@/lib/settings";

/** Is the line there? Then it is what lies behind the phone's clock. */
export function useOfflineLine(): boolean {
  const online = useOnline();
  const open = useOutbox().some((c) => c.state !== "kept");
  const loggedIn = !!useAuth().session;
  return OFFLINE && loggedIn && (!online || open);
}

export function OfflineLine() {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const here = usePathname();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const open = useOutbox().filter((c) => c.state !== "kept");
  const visible = useOfflineLine();
  if (!visible) return null;
  const contact = lastContact();
  const asks = open.some((c) => c.state !== "waiting");
  const words = [online ? null : contact ? t("offline.saved", { when: dayAndTime(new Date(contact).toISOString(), i18n.language) }) : t("offline.none"), open.length > 0 ? t(asks ? "queue.needsYou" : "queue.count", { count: open.length }) : null].filter(Boolean).join(" · ");
  return (
    <Pressable
      onPress={() => (here === "/waiting" ? undefined : router.push("/waiting"))}
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      style={{ flexDirection: "row", alignItems: "center", gap: space.sm, paddingTop: insets.top + 6, paddingBottom: 6, paddingHorizontal: space.lg, backgroundColor: asks ? colors.dangerTint : colors.warningTint }}
    >
      <Icon name={online ? "send" : "offline"} size={18} color={asks ? colors.dangerText : colors.warningText} />
      <AppText variant="caption" color={asks ? colors.dangerText : colors.warningText} style={{ flex: 1, fontFamily: fonts.semibold }}>
        {words}
      </AppText>
    </Pressable>
  );
}
