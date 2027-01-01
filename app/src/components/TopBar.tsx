// On a computer: the slim bar over every page, with the page's name, the language, the look and the person.
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, View } from "react-native";

import { radius, space, touch } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { useConfirmSignOut } from "@/features/auth/useConfirmSignOut";
import { useHere } from "@/features/places";
import { shown } from "@/lib/names";
import { useColors, useSettings } from "@/lib/settings";
import { AppText } from "./AppText";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { OtherLanguage } from "./SettingsChoices";

/** `title`: the page's own name; without it, its name in the menu. `under`: a page opened over another one. */
export function TopBar({ title, under = false }: { title?: string; under?: boolean }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const { dark, setTheme } = useSettings();
  const { profile, changeMe } = useAuth();
  const { here, isOwn } = useHere();
  const name = title || here?.title || t("tabs.account");
  const inside = under && !isOwn;
  return (
    <View role="banner" style={{ height: 60, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xl, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.border }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.sm }}>
        {inside ? (
          <>
            <IconButton icon="back" label={t("common.goBack")} size={19} color={colors.textSecondary} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
            {here && here.title !== name ? <AppText variant="secondary">{`${here.title}  /`}</AppText> : null}
          </>
        ) : null}
        <AppText variant="section" accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
          {name}
        </AppText>
      </View>
      <OtherLanguage color={colors.text} fill="transparent" onChosen={(language) => void changeMe({ language }).catch(() => {})} />
      <IconButton icon={dark ? "light" : "dark"} label={t(dark ? "menu.toLight" : "menu.toDark")} size={20} onPress={() => setTheme(dark ? "light" : "dark")} />
      {profile ? <Person name={shown(profile.full_name)} username={profile.username} /> : null}
    </View>
  );
}

/** The person's name: Account and Log out are under it. */
function Person({ name, username }: { name: string; username: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const { rtl } = useSettings();
  const signOut = useConfirmSignOut();
  const [open, setOpen] = useState(false);
  const then = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${username}`}
        aria-expanded={open}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: touch.small, paddingHorizontal: space.sm, borderRadius: radius.chip, backgroundColor: pressed ? colors.pressed : "transparent" })}
      >
        <Icon name="account" size={30} color={colors.brand} />
        <View>
          <AppText variant="bodyStrong">{name}</AppText>
          <AppText variant="caption" raw>
            {username}
          </AppText>
        </View>
        <Icon name="openList" size={15} color={colors.textSecondary} />
      </Pressable>
      {open ? (
        <Modal transparent visible onRequestClose={() => setOpen(false)}>
          <View {...({ dir: rtl ? "rtl" : "ltr" } as object)} style={{ flex: 1 }}>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel={t("common.close")} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
            <View style={{ position: "absolute", top: 56, end: space.xl, width: 210, padding: space.xs, gap: space.xs, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, boxShadow: `0px 8px 24px ${colors.shadow}` }}>
              <MenuRow label={t("tabs.account")} icon="account" onPress={then(() => router.navigate("/account"))} />
              <MenuRow label={t("account.signOut")} icon="logOut" onPress={then(signOut)} />
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

function MenuRow({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 42, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderRadius: radius.chip, backgroundColor: pressed ? colors.pressed : "transparent" })}>
      <Icon name={icon} size={20} color={colors.textSecondary} />
      <AppText variant="body">{label}</AppText>
    </Pressable>
  );
}
