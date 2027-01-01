// Who is logged in, their own phone number and password, the language and the look (light, dark, or like the phone), and logging out.
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { TextField } from "@/components/Form";
import { Card, Lead, List, ListRow } from "@/components/List";
import { askFirst, Sheet, showToast } from "@/components/Popup";
import { PushSheet } from "@/components/PushAsk";
import { RolePage } from "@/components/RolePage";
import { LanguageChoice, LookChoice } from "@/components/SettingsChoices";

import { useAuth } from "@/features/auth/authStore";
import { PasswordForm } from "@/features/auth/PasswordForm";
import { useDrafts } from "@/features/inspector/drafts";
import { ApiError, isOffline } from "@/lib/api";
import { dayAndTime } from "@/lib/dates";
import { shown } from "@/lib/names";
import { pushState } from "@/lib/push";
import { OFFLINE } from "@/lib/offline/mode";
import { lastContact } from "@/lib/offline/online";
import { useOutbox } from "@/lib/offline/outbox";
import { useColors } from "@/lib/settings";

function PhoneSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { profile, changeMe } = useAuth();
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await changeMe({ phone: phone.trim() || null });
      showToast({ text: t("admin.saved") });
      onClose();
    } catch (e) {
      setError(t(e instanceof ApiError && e.message === "bad_phone" ? "account.badPhone" : isOffline(e) ? "login.error.offline" : "admin.person.failed"));
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={t("admin.person.phoneNumber")} onClose={onClose}>
      <TextField label={t("account.yourPhone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={20} error={error} style={{ direction: "ltr", textAlign: "left", writingDirection: "ltr" }} />
      {profile?.role === "farm_owner" ? <AppText variant="secondary">{t("account.whoSeesPhone")}</AppText> : null}
      <AppText variant="caption">{t("account.onlyAdmin")}</AppText>
      <ButtonRow>
        <Button label={busy ? t("admin.saving") : t("account.savePhone")} onPress={() => void save()} disabled={busy} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}

export default function AccountScreen() {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const { profile, signOut, changeMe } = useAuth();
  const [sheet, setSheet] = useState<"phone" | "password" | "push" | null>(null);
  const [messages, setMessages] = useState<"on" | "off" | "ask" | "never" | null>(null);
  useEffect(() => void pushState().then(setMessages), [sheet]);
  const router = useRouter();

  // Ask first: a wrong tap shouldn't log out someone who may not remember the password.
  const waiting = useOutbox().filter((c) => c.state !== "kept").length;
  const half = useDrafts();
  const confirmSignOut = () => {
    if (waiting > 0)
      return askFirst({ icon: "send", tone: "warning", title: t("account.cantLeave"), body: t("account.cantLeaveBody", { count: waiting }), yes: t("queue.see"), no: t("account.stay"), onYes: () => router.push("/waiting") });
    if (half.length > 0)
      return askFirst({ icon: "camera", tone: "danger", title: t("account.draftTitle", { count: half.length }), body: t("account.draftBody", { names: half.map((d) => shown(d.parcel)).join(", ") }), yes: t("account.draftLeave"), no: t("account.draftStay"), onYes: () => void signOut() });
    askFirst({ icon: "logOut", tone: "warning", title: t("account.signOutTitle"), body: t("account.signOutConfirm"), yes: t("account.signOut"), onYes: () => void signOut() });
  };

  return (
    <RolePage
      over={profile ? t(`account.role.${profile.role}`) : undefined}
      title={profile?.full_name ?? t("tabs.account")}
      sub={profile?.username}
      // The admin comes here by a button, not by the menu, so there is a button back.
      end={
        profile?.role === "admin" ? (
          <IconButton icon="close" label={t("common.goBack")} color={colors.heroText} fill={colors.heroTile} onPress={() => (router.canGoBack() ? router.back() : router.navigate("/"))} />
        ) : undefined
      }
    >
      {OFFLINE ? (
        <List>
          <ListRow title={t("queue.title")} sub={t("queue.count", { count: waiting })} lead={<Lead icon="send" tone={waiting ? "warning" : "plain"} />} onPress={() => router.push("/waiting")} />
          <ListRow title={t("offline.onPhone")} sub={lastContact() ? t("offline.updated", { when: dayAndTime(new Date(lastContact()!).toISOString(), i18n.language) }) : t("offline.none")} lead={<Lead icon="phone" />} />
        </List>
      ) : null}
      <AppText variant="section" accessibilityRole="header">
        {t("account.details")}
      </AppText>
      <List>
        <ListRow title={t("admin.person.phoneNumber")} sub={profile?.phone ?? t("admin.person.noPhone")} lead={<Lead icon="call" />} onPress={() => setSheet("phone")} />
        <ListRow title={t("password.change")} lead={<Lead icon="key" />} onPress={() => setSheet("password")} />
      </List>
      <AppText variant="section" accessibilityRole="header">
        {t("account.app")}
      </AppText>
      <Card>
        <LanguageChoice label={t("account.language")} onChosen={(language) => void changeMe({ language }).catch(() => {})} />
        <LookChoice />
      </Card>
      {(profile?.role === "farm_owner" || profile?.role === "inspector") && messages !== "never" && messages !== null ? (
        <List>
          <ListRow title={t("push.setting")} sub={t(`push.state.${messages}`)} lead={<Lead icon="alerts" />} onPress={messages === "ask" ? () => setSheet("push") : undefined} />
        </List>
      ) : null}
      <ButtonRow>
        <Button label={t("account.signOut")} icon="logOut" kind="secondary" onPress={confirmSignOut} />
      </ButtonRow>
      <AppText variant="caption">{t("account.close")}</AppText>
      <AppText variant="caption">{t("account.copernicus", { year: String(new Date().getFullYear()) })}</AppText>
      {sheet === "password" ? (
        <Sheet visible title={t("password.change")} onClose={() => setSheet(null)}>
          <PasswordForm
            askCurrent
            submit={t("password.save")}
            onDone={() => {
              setSheet(null);
              showToast({ text: t("password.saved") });
            }}
          />
          <ButtonRow>
            <Button label={t("common.goBack")} kind="quiet" onPress={() => setSheet(null)} />
          </ButtonRow>
        </Sheet>
      ) : null}
      {sheet === "push" && (profile?.role === "farm_owner" || profile?.role === "inspector") ? <PushSheet role={profile.role} visible onClose={() => setSheet(null)} /> : null}
      {sheet === "phone" ? <PhoneSheet onClose={() => setSheet(null)} /> : null}
    </RolePage>
  );
}
