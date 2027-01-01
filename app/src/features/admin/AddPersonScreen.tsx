// Admin: add a person. The server makes the starting password; it is shown once, on this page.
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button, ButtonRow } from "@/components/Button";
import { Segments, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Lead } from "@/components/List";
import { space } from "@/constants/theme";
import type { Role } from "@/features/auth/authStore";
import { adminRepo, type NewLogin } from "./adminRepo";
import { SecretLines } from "./SecretSheet";
import { useColors } from "@/lib/settings";

const NEW_ROLES: Role[] = ["farm_owner", "moderator", "inspector"]; // roles the admin can give
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const LTR = { direction: "ltr", textAlign: "left", writingDirection: "ltr" } as const;
// "Ahmed Ali" -> "ahmed.ali" (only a suggestion; the admin can change it)
const suggestUsername = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 30);

export function AddPersonScreen() {
  const colors = useColors();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role>("farm_owner");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [typed, setTyped] = useState<string | null>(null); // null = the suggested username
  const [saving, setSaving] = useState(false);
  const [taken, setTaken] = useState(false);
  const [failed, setFailed] = useState(false);
  const [made, setMade] = useState<(NewLogin & { name: string }) | null>(null);
  const username = typed ?? suggestUsername(name);
  const ready = name.trim().length >= 2 && USERNAME.test(username);

  const add = async () => {
    setSaving(true);
    setTaken(false);
    setFailed(false);
    try {
      const login = await adminRepo.createPerson({ fullName: name, role, username, phone });
      setMade({ ...login, name: name.trim() });
      await queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
    } catch (e) {
      if ((e as Error).message === "username_taken") setTaken(true);
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  if (made) return <LoginReady login={made} />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("admin.people.add") }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <Segments label={t("admin.people.role")} value={role} onChange={setRole} choices={NEW_ROLES.map((r) => ({ value: r, label: t(`account.role.${r}`) }))} />
        <TextField label={t("admin.people.name")} value={name} onChangeText={setName} maxLength={80} />
        <TextField
          label={t("admin.people.username")}
          hint={t("admin.people.usernameHint")}
          error={taken ? t("admin.people.usernameTaken") : null}
          value={username}
          onChangeText={(v) => {
            setTyped(v.replace(/\s/g, "").toLowerCase());
            setTaken(false);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={30}
          style={LTR}
        />
        <TextField label={t("admin.people.phone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} style={LTR} />
        {failed ? <Banner tone="danger" title={t("admin.people.addFailed")} /> : null}
      </FormScroll>
      <BottomBar>
        <Button label={saving ? t("admin.saving") : t("admin.people.makeLogin")} onPress={() => void add()} disabled={!ready || saving} />
      </BottomBar>
    </View>
  );
}

/** The new login, once, and the way to what comes next: giving parcels. */
function LoginReady({ login }: { login: NewLogin & { name: string } }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: "" }} />
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", width: "100%", maxWidth: 480, alignSelf: "center", padding: space.xl, gap: space.lg }}>
        <Lead icon="key" tone="success" size={76} />
        <AppText variant="title" accessibilityRole="header">
          {t("admin.people.loginFor", { name: login.name })}
        </AppText>
        <AppText variant="body" color={colors.textSecondary}>
          {t("admin.passwordNote")}
        </AppText>
        <SecretLines
          lines={[
            { label: t("admin.username"), value: login.username },
            { label: t("admin.password"), value: login.password },
          ]}
        />
        <View style={{ gap: space.sm }}>
          <ButtonRow>
            <Button label={t("admin.people.giveNow")} icon="fields" onPress={() => router.replace({ pathname: "/admin/person/[id]", params: { id: login.profileId } })} />
          </ButtonRow>
          <ButtonRow>
            <Button label={t("admin.done")} kind="quiet" onPress={() => router.dismissTo("/people")} />
          </ButtonRow>
        </View>
      </ScrollView>
    </View>
  );
}
