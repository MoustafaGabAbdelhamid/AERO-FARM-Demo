// Admin: sensor boxes. Add a box to a parcel (its secret key is shown once, to be put in
// the box's settings), see whether each box works, rename it, make a new key, turn it off,
// or delete it.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, ChoiceChips, EnglishNameField, Notice, SwitchRow, TextField } from "@/components/Form";
import { Icon } from "@/components/Icon";
import { StateMessage } from "@/components/StateMessage";
import { STATUS } from "@/constants/labels";
import { colors, radius, space } from "@/constants/theme";
import { listSensors, minutesSince, SENSOR_QUIET_MINUTES, type Sensor } from "@/features/sensors/sensorsRepo";
import { confirmAction } from "@/lib/confirm";
import { nameFixesRepo } from "@/lib/nameFixesRepo";
import { nameToEnglish } from "@/lib/names";
import { adminRepo } from "./adminRepo";
import { CodeBox } from "./CodeBox";

export function SensorsScreen() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const sensors = useQuery({ queryKey: ["sensors", "all"], queryFn: () => listSensors(), refetchInterval: 60_000 });
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms });
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels });

  const [adding, setAdding] = useState(false);
  const [farmId, setFarmId] = useState<string | null>(null);
  const [parcelId, setParcelId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<{ name: string; key: string } | null>(null);

  const parcelLabel = (pid: string) => {
    const p = parcels.data?.find((x) => x.id === pid);
    const f = p ? farms.data?.find((x) => x.id === p.farmId) : undefined;
    return p ? `${p.name} · ${f?.name ?? ""}` : "";
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await queryClient.invalidateQueries({ queryKey: ["sensors"] });
    } catch {
      setError(t("admin.person.failed"));
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    void run(async () => {
      if (!parcelId || !name.trim()) return;
      const made = await adminRepo.createSensor(parcelId, name);
      setKey({ name: name.trim(), key: made.deviceKey });
      setAdding(false);
      setName("");
      setParcelId(null);
    });

  // english null = the app's own English for the name
  const [renaming, setRenaming] = useState<{ id: string; name: string; english: string | null } | null>(null);

  const remove = (s: Sensor) =>
    confirmAction(t("admin.sensors.delete"), t("admin.sensors.deleteConfirm", { name: s.name }), t("admin.sensors.delete"), t("account.cancel"), () =>
      void run(() => adminRepo.deleteSensor(s.id)),
    );

  const saveName = () =>
    void run(async () => {
      if (!renaming || !renaming.name.trim()) return;
      await adminRepo.renameSensor(renaming.id, renaming.name);
      await nameFixesRepo.save(renaming.name, renaming.english ?? nameToEnglish(renaming.name));
      setRenaming(null);
    });

  const newKey = (s: Sensor) =>
    confirmAction(t("admin.sensors.newKey"), t("admin.sensors.newKeyConfirm"), t("admin.sensors.newKey"), t("account.cancel"), () =>
      void run(async () => setKey({ name: s.name, key: await adminRepo.newSensorKey(s.id) })),
    );

  return (
    <ScrollView
      contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 48 }}
      refreshControl={<RefreshControl refreshing={sensors.isRefetching} onRefresh={() => void sensors.refetch()} />}
    >
      {key ? (
        <CodeBox title={t("admin.sensors.keyFor", { name: key.name })} lines={[{ value: key.key }]} note={t("admin.sensors.keyNote")} onDone={() => setKey(null)} />
      ) : null}
      {error ? <Notice tone="warning" text={error} /> : null}

      {adding ? (
        <Card>
          <AppText variant="section">{t("admin.sensors.add")}</AppText>
          <TextField label={t("admin.sensors.name")} value={name} onChangeText={setName} maxLength={60} placeholder={t("admin.sensors.namePlaceholder")} />
          <ChoiceChips
            label={t("admin.person.farm")}
            value={farmId}
            onChange={(v) => {
              setFarmId(v);
              setParcelId(null);
            }}
            choices={(farms.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
          />
          {farmId ? (
            <ChoiceChips
              label={t("admin.person.parcel")}
              value={parcelId}
              onChange={setParcelId}
              choices={(parcels.data ?? [])
                .filter((p) => p.farmId === farmId)
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
                .map((p) => ({ value: p.id, label: p.name }))}
            />
          ) : null}
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Button label={t("account.cancel")} icon="close" kind="secondary" onPress={() => setAdding(false)} />
            <Button label={busy ? t("admin.saving") : t("admin.sensors.addButton")} icon="key" onPress={add} disabled={!parcelId || !name.trim() || busy} />
          </View>
        </Card>
      ) : (
        <View style={{ flexDirection: "row" }}>
          <Button label={t("admin.sensors.add")} icon="add" onPress={() => setAdding(true)} />
        </View>
      )}

      {sensors.isPending ? (
        <View style={{ height: 100, borderRadius: radius.card, backgroundColor: colors.placeholder }} />
      ) : (sensors.data ?? []).length === 0 ? (
        <StateMessage icon="sensor" title={t("admin.sensors.emptyTitle")} body={t("admin.sensors.emptyBody")} />
      ) : (
        sensors.data!.map((s) => {
          const mins = s.latest ? minutesSince(s.latest.measuredAt) : null;
          return (
            <Card key={s.id}>
              {renaming?.id === s.id ? (
                <View style={{ gap: space.sm }}>
                  <TextField label={t("admin.sensors.name")} value={renaming.name} onChangeText={(v) => setRenaming({ ...renaming, name: v })} maxLength={60} />
                  <EnglishNameField
                    value={renaming.english ?? nameToEnglish(renaming.name)}
                    onChangeText={(v) => setRenaming({ ...renaming, english: v })}
                  />
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                    <Button label={t("admin.save")} icon="done" onPress={saveName} disabled={busy || !renaming.name.trim()} />
                    <Button label={t("account.cancel")} icon="close" kind="secondary" onPress={() => setRenaming(null)} />
                  </View>
                </View>
              ) : (
                <View>
                  <AppText variant="section">{s.name}</AppText>
                  <AppText variant="secondary">{parcelLabel(s.parcelId)}</AppText>
                </View>
              )}
              {/* The admin only needs to know whether the box works, not what it measures. */}
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
                <Icon
                  name={mins !== null && mins <= SENSOR_QUIET_MINUTES ? "healthy" : "stressed"}
                  size={20}
                  color={mins !== null && mins <= SENSOR_QUIET_MINUTES ? STATUS.healthy.text : colors.warningText}
                />
                <AppText variant="bodyStrong" color={mins !== null && mins <= SENSOR_QUIET_MINUTES ? STATUS.healthy.text : colors.warningText}>
                  {!s.isActive ? t("admin.sensors.off") : mins === null ? t("admin.sensors.never") : mins <= SENSOR_QUIET_MINUTES ? t("admin.sensors.working") : t("admin.sensors.notSending")}
                </AppText>
              </View>
              {mins !== null ? <AppText variant="caption">{t("admin.sensors.lastSeen", { count: mins })}</AppText> : null}
              <SwitchRow label={t("admin.sensors.active")} value={s.isActive} onChange={(on) => void run(() => adminRepo.setSensorActive(s.id, on))} />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                <Button label={t("admin.sensors.newKey")} icon="key" kind="secondary" onPress={() => newKey(s)} disabled={busy} />
                <Button label={t("admin.sensors.rename")} icon="manage" kind="secondary" onPress={() => setRenaming({ id: s.id, name: s.name, english: null })} disabled={busy} />
                <Button label={t("admin.sensors.delete")} icon="remove" kind="secondary" onPress={() => remove(s)} disabled={busy} />
              </View>
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}
