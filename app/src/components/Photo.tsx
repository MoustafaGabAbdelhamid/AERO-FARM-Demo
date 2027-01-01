// A private photo of a report: small in the page, and as big as the screen after a tap.
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { mapStyle, space } from "@/constants/theme";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { IconButton } from "./Button";
import { useColors } from "@/lib/settings";

function usePhoto(path: string | undefined) {
  return useQuery({ queryKey: ["photo", path], enabled: !!path, queryFn: () => inspectionsRepo.photo(path!), staleTime: Infinity }).data;
}

/** The first photo in a list. The row's words say what it is, so a screen reader skips it. */
export function Thumbnail({ path }: { path: string | undefined }) {
  const colors = useColors();
  const photo = usePhoto(path);
  return (
    <View aria-hidden style={{ width: 60, height: 72, borderRadius: 10, overflow: "hidden", backgroundColor: colors.placeholder }}>
      {photo ? <Image source={photo} style={{ flex: 1 }} contentFit="cover" /> : null}
    </View>
  );
}

export function Photo({ path, label }: { path: string; label: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const photo = usePhoto(path);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={!photo}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{ flexGrow: 1, flexBasis: "30%", maxWidth: 220, aspectRatio: 0.8, borderRadius: 10, overflow: "hidden", backgroundColor: colors.placeholder }}
      >
        {photo ? <Image source={photo} style={{ flex: 1 }} contentFit="cover" /> : null}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
        <View role="dialog" aria-label={label} accessibilityViewIsModal style={{ flex: 1, backgroundColor: mapStyle.photo }}>
          <Image source={photo} style={{ flex: 1 }} contentFit="contain" />
          <View style={{ position: "absolute", top: insets.top + space.md, end: space.md }}>
            <IconButton icon="close" label={t("common.close")} color={mapStyle.tagText} fill={mapStyle.tag} onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}
