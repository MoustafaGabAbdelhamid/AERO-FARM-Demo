// The website needs the internet for everything: when it is gone, a line at the top says so.
import { useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { space } from "@/constants/theme";
import { Button } from "./Button";
import { Banner } from "./Label";

const watch = (changed: () => void) => {
  if (Platform.OS !== "web") return () => {};
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};
const isOff = () => Platform.OS === "web" && navigator.onLine === false;

export function WebOffline() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const off = useSyncExternalStore(watch, isOff, () => false);
  if (!off) return null;
  return (
    <View style={{ padding: space.md }}>
      <Banner tone="warning" icon="offline" title={t("offline.web")}>
        <Button label={t("common.retry")} kind="secondary" small inline onPress={() => void queryClient.refetchQueries({ type: "active" })} />
      </Banner>
    </View>
  );
}
