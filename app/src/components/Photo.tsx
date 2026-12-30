// A private photo of a report: small in the page, and as big as the screen after a tap.
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, mapStyle, space } from "@/constants/theme";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { IconButton } from "./Button";

function usePhotoUrl(path: string | undefined) {
  // The link works for an hour.
  return useQuery({ queryKey: ["photoUrl", path], enabled: !!path, queryFn: () => inspectionsRepo.photoUrl(path!), staleTime: 50 * 60_000 }).data;
}

/** The first photo in a list. The row's words say what it is, so a screen reader skips it. */
export function Thumbnail({ path }: { path: string | undefined }) {
  const url = usePhotoUrl(path);
  return (
    <View aria-hidden style={{ width: 60, height: 72, borderRadius: 10, overflow: "hidden", backgroundColor: colors.placeholder }}>
      {url ? <Image source={{ uri: url }} style={{ flex: 1 }} contentFit="cover" /> : null}
    </View>
  );
}

export function Photo({ path, label }: { path: string; label: string }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const url = usePhotoUrl(path);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={!url}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{ flexGrow: 1, flexBasis: "30%", maxWidth: 220, aspectRatio: 0.8, borderRadius: 10, overflow: "hidden", backgroundColor: colors.placeholder }}
      >
        {url ? <Image source={{ uri: url }} style={{ flex: 1 }} contentFit="cover" /> : null}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
        <View role="dialog" aria-label={label} accessibilityViewIsModal style={{ flex: 1, backgroundColor: mapStyle.photo }}>
          <Image source={{ uri: url }} style={{ flex: 1 }} contentFit="contain" />
          <View style={{ position: "absolute", top: insets.top + space.md, end: space.md }}>
            <IconButton icon="close" label={t("common.close")} color={mapStyle.tagText} fill={mapStyle.tag} onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}
