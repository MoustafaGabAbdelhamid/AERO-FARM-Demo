// Admin: one person: name and phone, their parcels (give several at once, or remove), the reports asked
// (inspectors), a new password, and on or off. Farm owners get single parcels; moderators and
// inspectors can also get a whole farm. The role and username can't change: the username is their login.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow, IconButton } from "@/components/Button";
import { CheckChips, EnglishNameField, SwitchRow, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Card, ChoiceMark, Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { ParcelPicture } from "@/components/ParcelPicture";
import { PickField } from "@/components/PickField";
import { askFirst, Sheet, showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { useFields } from "@/features/fields/hooks";
import { useParcelOwners } from "@/features/moderator/useParcelOwners";
import { guessEnglish, shown } from "@/lib/names";
import { adminRepo, type Assignment, type FarmRow, type NewLogin, type ParcelRow, type Person } from "./adminRepo";
import { InspectorRequests } from "./InspectorRequests";
import { SecretSheet } from "./SecretSheet";
import { useColors } from "@/lib/settings";

export function PersonScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const person = people.data?.find((p) => p.id === id);
  if (people.isPending) return <LoadingScreen />;
  if (people.isError)
    return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void people.refetch()} />;
  if (!person) return <StateMessage icon="notFound" title={t("admin.person.notFound")} body=" " />;
  return <PersonPage person={person} />;
}

function PersonPage({ person }: { person: Person }) {
  const colors = useColors();
  const { t } = useTranslation();
  const { id } = person;
  const queryClient = useQueryClient();
  const { profile: me } = useAuth();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data?.filter((f) => !f.archivedAt) ?? [];
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels }).data ?? [];
  const given = useQuery({ queryKey: ["admin", "assignments", id], queryFn: () => adminRepo.assignments(id) }).data?.filter((a) => farms.some((f) => f.id === a.farmId)) ?? []; // an archived farm isn't shown
  const fields = useFields().data ?? [];
  const [sheet, setSheet] = useState<"details" | "give" | null>(null);
  const [login, setLogin] = useState<NewLogin | null>(null);
  const [taking, setTaking] = useState<Taking | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = person.role === "admin";

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(t(e instanceof Error && e.message === "open_requests" ? "admin.take.changed" : "admin.person.failed"));
    } finally {
      setBusy(false);
    }
  };
  const refreshPeople = () => queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
  const refreshGiven = () => queryClient.invalidateQueries({ queryKey: ["admin", "assignments", id] });

  const makePassword = () =>
    askFirst({
      tone: "warning",
      icon: "key",
      title: t("admin.person.newPassword"),
      body: t("admin.person.newPasswordConfirm"),
      yes: t("admin.person.newPassword"),
      onYes: () => void run(async () => setLogin(await adminRepo.newPassword(id))),
    });
  const takeAway = (a: Assignment, what: string) =>
    void run(async () => {
      // An inspector may have open requests there: they need an answer first.
      const { open, others } = person.role === "inspector" ? await adminRepo.openRequestsOf(a.id) : { open: 0, others: [] };
      if (open > 0) return setTaking({ access: a, what, open, others });
      askFirst({
        tone: "warning",
        icon: "close",
        title: t("admin.person.remove"),
        body: t("admin.person.removeConfirm", { what }),
        yes: t("admin.person.remove"),
        onYes: () =>
          void run(async () => {
            await adminRepo.unassign(a.id);
            await refreshGiven();
          }),
      });
    });
  const setActive = (on: boolean) =>
    void run(async () => {
      await adminRepo.setActive(id, on);
      await refreshPeople();
    });
  const switchOff = () =>
    askFirst({
      tone: "danger",
      icon: "off",
      title: t("admin.person.offTitle", { name: shown(person.fullName) }),
      body: t("admin.person.offBody"),
      yes: t("admin.person.offYes"),
      onYes: () => setActive(false),
    });

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: shown(person.fullName) }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.xl, paddingBottom: 48 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg }}>
          <Lead icon="account" size={56} tone={person.isActive ? "info" : "plain"} />
          <View style={{ flex: 1 }}>
            <AppText variant="title" accessibilityRole="header" style={{ fontSize: 24 }}>
              {person.fullName}
            </AppText>
            <AppText variant="secondary">{`${t(`account.role.${person.role}`)} · ${person.username}`}</AppText>
          </View>
        </View>
        {error ? <Banner tone="danger" title={error} /> : null}

        {/* The one admin account is managed outside the app. */}
        {isAdmin ? (
          <AppText variant="secondary">{t("admin.person.adminSeesAll")}</AppText>
        ) : (
          <>
            <View style={{ gap: space.md }}>
              <List>
                <ListRow title={t("admin.person.phoneNumber")} sub={person.phone ?? t("admin.person.noPhone")} lead={<Lead icon="call" />} />
              </List>
              <Button label={t("admin.person.edit")} icon="manage" kind="soft" small inline onPress={() => setSheet("details")} />
            </View>

            <View style={{ gap: space.md }}>
              <AppText variant="section" accessibilityRole="header">
                {t("admin.person.parcels")}
              </AppText>
              {given.length === 0 ? (
                <AppText variant="secondary">{t("admin.person.noParcels")}</AppText>
              ) : (
                <List>
                  {given.map((a) => {
                    const farm = farms.find((f) => f.id === a.farmId)?.name ?? "";
                    const parcel = a.parcelId ? (parcels.find((p) => p.id === a.parcelId)?.name ?? "") : null;
                    const field = fields.find((f) => f.id === a.parcelId);
                    return (
                      <ListRow
                        key={a.id}
                        title={parcel ?? farm}
                        sub={parcel === null ? t("admin.person.wholeFarm") : farm}
                        lead={field ? <ParcelPicture field={field} size={44} plain /> : <Lead icon="fields" />}
                        end={<IconButton icon="close" size={20} color={colors.textSecondary} label={`${t("admin.person.remove")}: ${shown(parcel ?? farm)}`} onPress={() => takeAway(a, parcel ?? farm)} />}
                      />
                    );
                  })}
                </List>
              )}
              <ButtonRow>
                <Button label={t("admin.person.add")} icon="add" kind="soft" onPress={() => setSheet("give")} />
              </ButtonRow>
            </View>

            {person.role === "inspector" ? <InspectorRequests inspectorId={id} hasAccess={given.length > 0} /> : null}

            <View style={{ gap: space.md }}>
              <AppText variant="section" accessibilityRole="header">
                {t("admin.person.login")}
              </AppText>
              <Card>
                <AppText variant="secondary">{t("admin.person.loginHint")}</AppText>
                <ButtonRow>
                  <Button label={t("admin.person.newPassword")} icon="key" kind="secondary" onPress={makePassword} disabled={busy} />
                </ButtonRow>
                {id === me?.id ? null : (
                  <>
                    <SwitchRow
                      label={t("admin.person.active")}
                      value={person.isActive}
                      onChange={(on) => (on ? setActive(true) : switchOff())}
                    />
                    <AppText variant="caption">{t(person.isActive ? "admin.person.whenOn" : "admin.person.whenOff")}</AppText>
                  </>
                )}
              </Card>
            </View>
          </>
        )}
      </FormScroll>

      {sheet === "details" ? <DetailsSheet person={person} onClose={() => setSheet(null)} onSaved={refreshPeople} /> : null}
      {sheet === "give" ? <GiveSheet person={person} farms={farms} parcels={parcels} given={given} onClose={() => setSheet(null)} onGiven={refreshGiven} /> : null}
      {taking ? (
        <TakeSheet
          name={person.fullName}
          taking={taking}
          onClose={() => setTaking(null)}
          onTake={(requests) => {
            setTaking(null);
            void run(async () => {
              await adminRepo.unassign(taking.access.id, requests);
              await refreshGiven();
              await queryClient.invalidateQueries({ queryKey: ["requests"] });
            });
          }}
        />
      ) : null}
      <SecretSheet
        title={t("admin.person.newPasswordFor", { name: person.fullName })}
        lines={
          login && [
            { label: t("admin.username"), value: login.username },
            { label: t("admin.password"), value: login.password },
          ]
        }
        note={t("admin.passwordNote")}
        onDone={() => setLogin(null)}
      />
    </View>
  );
}

type Taking = { access: Assignment; what: string; open: number; others: { id: string; name: string }[] };

/** The inspector has open requests there: give them to somebody else, or cancel them. */
function TakeSheet({ name, taking, onClose, onTake }: { name: string; taking: Taking; onClose: () => void; onTake: (requests: string) => void }) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<string | null>(null);
  const choices = [...taking.others.map((o) => ({ value: o.id, title: t("admin.take.give", { name: shown(o.name) }), sub: t("admin.take.hasFarm") })), { value: "cancel", title: t("admin.take.cancel", { count: taking.open }), sub: undefined }];
  return (
    <Sheet visible title={t("admin.take.title", { name: shown(name), count: taking.open })} onClose={onClose}>
      <AppText variant="secondary">{t("admin.take.what")}</AppText>
      <List>
        {choices.map((c) => (
          <ListRow key={c.value} role="radio" title={c.title} sub={c.sub} lead={<ChoiceMark on={choice === c.value} one />} selected={choice === c.value} onPress={() => setChoice(c.value)} />
        ))}
      </List>
      <ButtonRow>
        <Button label={t("admin.take.yes", { what: shown(taking.what) })} kind="danger" onPress={() => choice && onTake(choice)} disabled={!choice} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}

function DetailsSheet({ person, onClose, onSaved }: { person: Person; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t } = useTranslation();
  const [name, setName] = useState(person.nameAr);
  const [english, setEnglish] = useState(person.nameEn); // null = the app's own English
  const [phone, setPhone] = useState(person.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const shownEnglish = english ?? guessEnglish(name);

  const save = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await adminRepo.updatePerson(person.id, { fullName: name, english: shownEnglish, phone });
      await onSaved();
      showToast({ text: t("admin.saved") });
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={t("admin.person.edit")} onClose={onClose}>
      <TextField label={t("admin.people.name")} value={name} onChangeText={setName} maxLength={80} />
      <EnglishNameField value={shownEnglish} onChangeText={setEnglish} />
      <TextField label={t("admin.people.phone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} style={{ direction: "ltr", textAlign: "left", writingDirection: "ltr" }} />
      <AppText variant="caption">{t("admin.person.lockedHint")}</AppText>
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      <ButtonRow>
        <Button label={busy ? t("admin.saving") : t("admin.save")} onPress={() => void save()} disabled={busy || name.trim().length < 2} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}

/** Give parcels of one farm, or the whole farm (not to farm owners). */
function GiveSheet({ person, farms, parcels, given, onClose, onGiven }: { person: Person; farms: FarmRow[]; parcels: ParcelRow[]; given: Assignment[]; onClose: () => void; onGiven: () => Promise<void> }) {
  const { t } = useTranslation();
  const [farmId, setFarmId] = useState<string | null>(farms.length === 1 ? farms[0].id : null);
  const [picked, setPicked] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const hasWhole = given.some((a) => a.farmId === farmId && !a.parcelId);
  const left = parcels
    .filter((p) => p.farmId === farmId && !given.some((a) => a.parcelId === p.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map((p) => ({ value: p.id, label: p.name }));
  // Two owners of one parcel are allowed (a family), but never by mistake.
  const owners = useParcelOwners(farmId ?? "", person.role === "farm_owner" && !!farmId).data;
  const taken = picked.filter((p) => owners?.has(p));
  const [sure, setSure] = useState(false);

  const give = async () => {
    if (!farmId) return;
    if (taken.length > 0 && !sure) return setSure(true);
    setBusy(true);
    setFailed(false);
    try {
      await adminRepo.assignMany(person.id, farmId, whole ? null : picked);
      await onGiven();
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={t("admin.person.add")} onClose={onClose}>
      <PickField
        label={t("admin.person.farm")}
        title={t("admin.person.chooseFarm")}
        placeholder={t("admin.person.chooseFarm")}
        value={farmId}
        onChange={(v) => {
          setFarmId(v);
          setPicked([]);
          setWhole(false);
          setSure(false);
        }}
        choices={farms.map((f) => ({ value: f.id, label: f.name }))}
      />
      {!farmId ? null : hasWhole ? (
        <AppText variant="secondary">{t("admin.person.hasWholeFarm")}</AppText>
      ) : (
        <>
          {person.role === "farm_owner" ? null : <SwitchRow label={t("admin.person.wholeFarm")} value={whole} onChange={setWhole} />}
          {whole ? null : left.length > 0 ? (
            <CheckChips label={t("admin.person.parcels")} choices={left} values={picked} onChange={(v) => (setPicked(v), setSure(false))} allLabel={t("common.selectAll")} noneLabel={t("common.clear")} />
          ) : (
            <AppText variant="secondary">{t("admin.person.allTaken")}</AppText>
          )}
        </>
      )}
      {sure ? (
        <Banner tone="warning" title={t("admin.second.title", { count: taken.length })} body={`${taken.map((p) => `${shown(parcels.find((x) => x.id === p)?.name ?? "")}: ${(owners?.get(p) ?? []).map(shown).join(", ")}`).join("\n")}\n${t("admin.second.body")}`} />
      ) : null}
      {failed ? <Banner tone="danger" title={t("admin.person.assignFailed")} /> : null}
      <ButtonRow>
        <Button label={sure ? t("admin.second.yes") : whole ? t("admin.person.giveFarm") : picked.length === 0 ? t("admin.person.add") : t("admin.person.giveParcels", { count: picked.length })} onPress={() => void give()} disabled={busy || !farmId || hasWhole || (!whole && picked.length === 0)} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}
