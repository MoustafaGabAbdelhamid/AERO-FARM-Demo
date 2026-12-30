// Admin: everyone who can log in, by role, and "Add a person" (a username and a starting
// password made by the server, shown once). Tap a person to give them parcels, a new
// password, or turn them off. The app never makes admins (there is one fixed admin).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Appear } from "@/components/Motion";
import { Button } from "@/components/Button";
import { Card, ChoiceChips, Notice, TextField } from "@/components/Form";
import { Icon } from "@/components/Icon";
import { colors, radius, space } from "@/constants/theme";
import type { Role } from "@/features/auth/authStore";
import { AdminPage } from "./AdminPage";
import { adminRepo, type NewLogin, type Person } from "./adminRepo";
import { CodeBox } from "./CodeBox";

export const ROLES: Role[] = ["farm_owner", "inspector", "moderator", "admin"]; // groups shown
const NEW_ROLES: Role[] = ["farm_owner", "inspector", "moderator"]; // roles the admin can give

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
// "Ahmed Ali" -> "ahmed.ali" (only a suggestion; the admin can change it)
const suggestUsername = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 30);

export function PeopleScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });

  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTyped, setUsernameTyped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<(NewLogin & { name: string }) | null>(null);
  const shownUsername = usernameTyped ? username : suggestUsername(name);
  const ready = !!role && name.trim().length >= 2 && USERNAME.test(shownUsername);

  const add = async () => {
    if (!role || !ready) return;
    setSaving(true);
    setError(null);
    try {
      const login = await adminRepo.createPerson({ fullName: name, role, username: shownUsername, phone });
      setMade({ ...login, name: name.trim() });
      setAdding(false);
      setName("");
      setRole(null);
      setPhone("");
      setUsername("");
      setUsernameTyped(false);
      await queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
    } catch (e) {
      setError(t((e as Error).message === "username_taken" ? "admin.people.usernameTaken" : "admin.people.addFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminPage
      over={t("tabs.people")}
      title={people.isPending ? t("top.loading") : people.isError ? t("tabs.people") : t("top.admin.people", { count: people.data.length })}
      refreshing={people.isRefetching}
      onRefresh={() => void people.refetch()}
    >
      {made ? (
        <CodeBox
          title={t("admin.people.loginFor", { name: made.name })}
          lines={[
            { label: t("admin.username"), value: made.username },
            { label: t("admin.password"), value: made.password },
          ]}
          note={t("admin.passwordNote")}
          onDone={() => setMade(null)}
        />
      ) : null}

      {adding ? (
        <Card>
          <AppText variant="section">{t("admin.people.add")}</AppText>
          <TextField label={t("admin.people.name")} value={name} onChangeText={setName} maxLength={80} />
          <ChoiceChips
            label={t("admin.people.role")}
            value={role}
            onChange={setRole}
            choices={NEW_ROLES.map((r) => ({ value: r, label: t(`account.role.${r}`) }))}
          />
          <TextField
            label={t("admin.people.username")}
            value={shownUsername}
            onChangeText={(v) => {
              setUsername(v.replace(/\s/g, "").toLowerCase());
              setUsernameTyped(true);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={30}
          />
          <AppText variant="caption">{t("admin.people.usernameHint")}</AppText>
          <TextField label={t("admin.people.phone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
          {error ? <Notice tone="warning" text={error} /> : null}
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Button label={t("common.goBack")} icon="close" kind="secondary" onPress={() => setAdding(false)} />
            <Button label={saving ? t("admin.saving") : t("admin.people.makeLogin")} icon="key" onPress={add} disabled={!ready || saving} />
          </View>
        </Card>
      ) : (
        <View style={{ flexDirection: "row" }}>
          <Button label={t("admin.people.add")} icon="addPerson" onPress={() => setAdding(true)} />
        </View>
      )}

      {ROLES.map((r) => {
        const list = (people.data ?? []).filter((p) => p.role === r);
        if (list.length === 0) return null;
        return (
          <View key={r} style={{ gap: space.sm }}>
            <AppText variant="section" accessibilityRole="header">
              {t(`admin.people.group.${r}`)} ({list.length})
            </AppText>
            {list.map((p, i) => (
              <Appear key={p.id} index={i}>
                <PersonRow person={p} onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: p.id } })} />
              </Appear>
            ))}
          </View>
        );
      })}
    </AdminPage>
  );
}

function PersonRow({ person, onPress }: { person: Person; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        minHeight: 56,
        paddingHorizontal: space.md,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.pressed : colors.card,
        opacity: person.isActive ? 1 : 0.6,
      })}
    >
      <Icon name="account" size={26} color={colors.brand} />
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{person.fullName}</AppText>
        <AppText variant="caption">{person.username}</AppText>
        {!person.isActive ? <AppText variant="caption">{t("admin.person.off")}</AppText> : null}
      </View>
      <Icon name="forward" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}
