// Admin: one person. Their name and phone, their parcels (give several at once / remove), a new
// password, on / off, and delete. Farm owners get single parcels; moderators and inspectors can also
// get a whole farm. The role and username can't change: the username is their login.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { LoadingScreen } from "@/components/Motion";
import { Button } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import { Card, CheckChips, ChoiceChips, EnglishNameField, Notice, SwitchRow, TextField } from "@/components/Form";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space, touch } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { confirmAction } from "@/lib/confirm";
import { nameFixesRepo } from "@/lib/nameFixesRepo";
import { nameToEnglish, shown } from "@/lib/names";
import { adminRepo, type NewLogin } from "./adminRepo";
import { CodeBox } from "./CodeBox";
import { InspectorRequests } from "./InspectorRequests";

const WHOLE_FARM = "__whole_farm__";

export function PersonScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { profile: me } = useAuth();
  const people = useQuery({
    queryKey: ["admin", "people"],
    queryFn: adminRepo.people,
  });
  const farms = useQuery({
    queryKey: ["admin", "farms"],
    queryFn: adminRepo.farms,
  });
  const parcels = useQuery({
    queryKey: ["admin", "parcels"],
    queryFn: adminRepo.parcels,
  });
  const assignments = useQuery({
    queryKey: ["admin", "assignments", id],
    queryFn: () => adminRepo.assignments(id),
  });

  const [code, setCode] = useState<NewLogin | null>(null);
  const [farmId, setFarmId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [wholeFarm, setWholeFarm] = useState(false);
  const [details, setDetails] = useState<{ fullName: string; phone: string } | null>(null); // null = not edited
  const [english, setEnglish] = useState<string | null>(null); // null = the app's own English
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const person = people.data?.find((p) => p.id === id);
  if (people.isPending)
    return <LoadingScreen />;
  if (!person)
    return (
      <StateMessage
        icon="notFound"
        title={t("admin.person.notFound")}
        body=" "
      />
    );

  const farmName = (fid: string) =>
    farms.data?.find((f) => f.id === fid)?.name ?? "";
  const parcelName = (pid: string) =>
    parcels.data?.find((p) => p.id === pid)?.name ?? "";
  const isOwner = person.role === "farm_owner";
  const isAdmin = person.role === "admin";
  const isMe = person.id === me?.id;

  const run = async (work: () => Promise<void>, failText: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      setError(failText);
    } finally {
      setBusy(false);
    }
  };

  const makePassword = () =>
    confirmAction(
      t("admin.person.newPassword"),
      t("admin.person.newPasswordConfirm"),
      t("admin.person.newPassword"),
      t("account.cancel"),
      () =>
        void run(
          async () => setCode(await adminRepo.newPassword(id)),
          t("admin.person.failed"),
        ),
    );

  const addAssignment = () =>
    void run(async () => {
      if (!farmId || (!wholeFarm && picked.length === 0)) return;
      await adminRepo.assignMany(id, farmId, wholeFarm ? null : picked);
      setPicked([]);
      setWholeFarm(false);
      await queryClient.invalidateQueries({
        queryKey: ["admin", "assignments", id],
      });
    }, t("admin.person.assignFailed"));

  const form = details ?? { fullName: person.fullName, phone: person.phone ?? "" };
  const nameEnglish = english ?? nameToEnglish(form.fullName);
  const saveDetails = () =>
    void run(async () => {
      setSaved(false);
      if (details) await adminRepo.updatePerson(id, form);
      await nameFixesRepo.save(form.fullName, nameEnglish);
      await queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
      setDetails(null);
      setEnglish(null);
      setSaved(true);
    }, t("admin.person.failed"));

  const deletePerson = () =>
    confirmAction(
      t("admin.person.delete"),
      t("admin.person.deleteConfirm", { name: person.fullName }),
      t("admin.person.delete"),
      t("account.cancel"),
      () =>
        void (async () => {
          setBusy(true);
          setError(null);
          try {
            await adminRepo.deletePerson(id);
            await queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
            if (router.canGoBack()) router.back();
            else router.replace("/admin/people");
          } catch (e) {
            setError(e instanceof Error && e.message === "has_history" ? t("admin.person.hasHistory") : t("admin.person.failed"));
          } finally {
            setBusy(false);
          }
        })(),
    );

  const remove = (assignmentId: string, label: string) =>
    confirmAction(
      t("admin.person.remove"),
      t("admin.person.removeConfirm", { what: label }),
      t("admin.person.remove"),
      t("account.cancel"),
      () =>
        void run(async () => {
          await adminRepo.unassign(assignmentId);
          await queryClient.invalidateQueries({
            queryKey: ["admin", "assignments", id],
          });
        }, t("admin.person.failed")),
    );

  const setActive = (on: boolean) =>
    void run(async () => {
      await adminRepo.setActive(id, on);
      await queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
    }, t("admin.person.failed"));

  const taken = new Set(
    (assignments.data ?? []).map(
      (a) => `${a.farmId}:${a.parcelId ?? WHOLE_FARM}`,
    ),
  );
  const hasWholeFarm = !!farmId && taken.has(`${farmId}:${WHOLE_FARM}`);
  const parcelChoices = farmId && !hasWholeFarm
    ? (parcels.data ?? [])
        .filter((p) => p.farmId === farmId && !taken.has(`${farmId}:${p.id}`))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        .map((p) => ({ value: p.id, label: p.name }))
    : [];

  return (
    <>
      <Stack.Screen options={{ title: shown(person.fullName) }} />
      <FormScroll
        contentContainerStyle={{
          padding: space.lg,
          gap: space.md,
          paddingBottom: 48,
        }}
      >
        <View>
          <AppText variant="title">{person.fullName}</AppText>
          <AppText variant="secondary">
            {t(`account.role.${person.role}`)} · {person.username}
            {person.phone ? ` · ${person.phone}` : ""}
          </AppText>
        </View>

        {error ? <Notice tone="warning" text={error} /> : null}

        {code ? (
          <CodeBox
            title={t("admin.people.loginFor", { name: person.fullName })}
            lines={[
              { label: t("admin.username"), value: code.username },
              { label: t("admin.password"), value: code.password },
            ]}
            note={t("admin.passwordNote")}
            onDone={() => setCode(null)}
          />
        ) : null}

        {!isAdmin ? (
          <Card>
            <AppText variant="section">{t("admin.person.details")}</AppText>
            <TextField
              label={t("admin.people.name")}
              value={form.fullName}
              onChangeText={(v) => setDetails({ ...form, fullName: v })}
              maxLength={80}
            />
            <EnglishNameField value={nameEnglish} onChangeText={setEnglish} />
            <TextField
              label={t("admin.people.phone")}
              value={form.phone}
              onChangeText={(v) => setDetails({ ...form, phone: v })}
              keyboardType="phone-pad"
              maxLength={20}
            />
            <AppText variant="caption">{t("admin.person.lockedHint")}</AppText>
            {saved && !details && english === null ? <Notice tone="success" text={t("admin.saved")} /> : null}
            <View style={{ flexDirection: "row" }}>
              <Button
                label={t("admin.save")}
                icon="done"
                onPress={saveDetails}
                disabled={busy || (!details && english === null) || form.fullName.trim().length < 2}
              />
            </View>
          </Card>
        ) : null}

        {!isAdmin ? (
          <Card>
            <AppText variant="section">{t("admin.person.parcels")}</AppText>
            {(assignments.data ?? []).length === 0 ? (
              <AppText variant="secondary">
                {t("admin.person.noParcels")}
              </AppText>
            ) : (
              assignments.data!.map((a) => {
                const label = a.parcelId
                  ? `${parcelName(a.parcelId)} · ${farmName(a.farmId)}`
                  : `${farmName(a.farmId)} · ${t("admin.person.wholeFarm")}`;
                return (
                  <View
                    key={a.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: space.sm,
                    }}
                  >
                    <Icon name="fields" size={22} color={colors.brand} />
                    <AppText variant="body" style={{ flex: 1 }}>
                      {label}
                    </AppText>
                    <Pressable
                      onPress={() => remove(a.id, label)}
                      accessibilityRole="button"
                      accessibilityLabel={`${t("admin.person.remove")}: ${label}`}
                      style={{
                        minWidth: touch.min,
                        minHeight: touch.min,
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: radius.card,
                      }}
                    >
                      <Icon
                        name="remove"
                        size={22}
                        color={colors.warningText}
                      />
                    </Pressable>
                  </View>
                );
              })
            )}

            <View
              style={{
                gap: space.sm,
                paddingTop: space.sm,
                borderTopWidth: 1,
                borderTopColor: colors.border,
              }}
            >
              <AppText variant="bodyStrong">{t("admin.person.add")}</AppText>
              <ChoiceChips
                label={t("admin.person.farm")}
                value={farmId}
                onChange={(v) => {
                  setFarmId(v);
                  setPicked([]);
                  setWholeFarm(false);
                }}
                choices={(farms.data ?? []).map((f) => ({
                  value: f.id,
                  label: f.name,
                }))}
              />
              {farmId ? (
                hasWholeFarm ? (
                  <AppText variant="secondary">{t("admin.person.hasWholeFarm")}</AppText>
                ) : (
                  <>
                    {!isOwner ? (
                      <SwitchRow label={t("admin.person.wholeFarm")} value={wholeFarm} onChange={setWholeFarm} />
                    ) : null}
                    {!wholeFarm ? (
                      parcelChoices.length > 0 ? (
                        <CheckChips
                          label={t("admin.person.parcels")}
                          choices={parcelChoices}
                          values={picked}
                          onChange={setPicked}
                          allLabel={t("common.selectAll")}
                          noneLabel={t("common.clear")}
                        />
                      ) : (
                        <AppText variant="secondary">{t("admin.person.allTaken")}</AppText>
                      )
                    ) : null}
                  </>
                )
              ) : null}
              <View style={{ flexDirection: "row" }}>
                <Button
                  label={wholeFarm ? t("admin.person.giveFarm") : t("admin.person.giveParcels", { count: picked.length })}
                  icon="add"
                  onPress={addAssignment}
                  disabled={!farmId || (!wholeFarm && picked.length === 0) || busy}
                />
              </View>
            </View>
          </Card>
        ) : (
          <AppText variant="secondary">
            {t("admin.person.adminSeesAll")}
          </AppText>
        )}

        {person.role === "inspector" ? (
          <InspectorRequests
            inspectorId={person.id}
            farms={farms.data ?? []}
            parcels={parcels.data ?? []}
            assignments={assignments.data ?? []}
          />
        ) : null}

        {/* The one admin account is managed in the Supabase dashboard, not here. */}
        {!isAdmin ? (
          <Card>
            <AppText variant="section">{t("admin.person.login")}</AppText>
            <AppText variant="secondary">{t("admin.person.loginHint")}</AppText>
            <View style={{ flexDirection: "row" }}>
              <Button
                label={t("admin.person.newPassword")}
                icon="key"
                kind="secondary"
                onPress={makePassword}
                disabled={busy}
              />
            </View>
            {!isMe ? (
              <>
                <SwitchRow
                  label={t("admin.person.active")}
                  value={person.isActive}
                  onChange={setActive}
                />
                <AppText variant="caption">
                  {t("admin.person.activeHint")}
                </AppText>
              </>
            ) : null}
          </Card>
        ) : null}
        {!isAdmin && !isMe ? (
          <Card borderColor={colors.warningText}>
            <AppText variant="section">{t("admin.person.delete")}</AppText>
            <AppText variant="secondary">{t("admin.person.deleteHint")}</AppText>
            <View style={{ flexDirection: "row" }}>
              <Button label={t("admin.person.delete")} icon="remove" kind="secondary" onPress={deletePerson} disabled={busy} />
            </View>
          </Card>
        ) : null}
      </FormScroll>
    </>
  );
}
