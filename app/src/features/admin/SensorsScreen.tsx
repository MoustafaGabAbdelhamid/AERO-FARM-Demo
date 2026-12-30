// Admin: the sensor boxes: whether each one works. Tap one to rename it, make a new key, switch it off or
// delete it. A box's secret key is shown once, to be put in the box's settings.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, View } from "react-native";

import { BottomBar } from "@/components/BottomBar";
import { Button, ButtonRow } from "@/components/Button";
import { EnglishNameField, SwitchRow, TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import type { IconName } from "@/components/Icon";
import { Banner, Tag } from "@/components/Label";
import { Lead, List, ListRow, type Tone } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { PickField } from "@/components/PickField";
import { askFirst, Sheet, tell } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { colors, space } from "@/constants/theme";
import { listSensors, minutesSince, SENSOR_QUIET_MINUTES, type Sensor } from "@/features/sensors/sensorsRepo";
import { nameFixesRepo } from "@/lib/nameFixesRepo";
import { nameToEnglish } from "@/lib/names";
import { adminRepo, type FarmRow, type ParcelRow } from "./adminRepo";
import { SecretSheet } from "./SecretSheet";

type Secret = { name: string; key: string };

export function SensorsScreen() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const sensors = useQuery({ queryKey: ["sensors", "all"], queryFn: () => listSensors(), refetchInterval: 60_000 });
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data ?? [];
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels }).data ?? [];
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);
  const open = sensors.data?.find((s) => s.id === openId);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["sensors"] });

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <FormScroll
        contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}
        refreshControl={<RefreshControl refreshing={sensors.isRefetching} onRefresh={() => void sensors.refetch()} />}
      >
        {sensors.isPending ? (
          <Skeleton height={160} />
        ) : sensors.isError ? (
          <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void sensors.refetch()} />
        ) : sensors.data.length === 0 ? (
          <StateMessage icon="sensor" title={t("admin.sensors.emptyTitle")} body={t("admin.sensors.emptyBody")} />
        ) : (
          <List>
            {sensors.data.map((s) => {
              const state = stateOfBox(s);
              const parcel = parcels.find((p) => p.id === s.parcelId);
              return (
                <ListRow
                  key={s.id}
                  title={s.name}
                  sub={[parcel?.name, s.latest ? t("admin.sensors.lastSeen", { count: minutesSince(s.latest.measuredAt) }) : null].filter(Boolean).join(" · ")}
                  lead={<Lead icon="sensor" tone={state.tone} />}
                  labels={<Tag text={t(`admin.sensors.${state.text}`)} tone={state.tone} icon={state.icon} />}
                  onPress={() => setOpenId(s.id)}
                />
              );
            })}
          </List>
        )}
      </FormScroll>
      <BottomBar>
        <Button label={t("admin.sensors.add")} icon="add" onPress={() => setAdding(true)} />
      </BottomBar>
      {adding ? (
        <AddSheet
          farms={farms}
          parcels={parcels}
          onClose={() => setAdding(false)}
          onMade={(made) => {
            setAdding(false);
            setSecret(made);
            void refresh();
          }}
        />
      ) : null}
      {open ? <BoxSheet key={open.id} box={open} onClose={() => setOpenId(null)} onChanged={refresh} onKey={setSecret} /> : null}
      <SecretSheet title={t("admin.sensors.keyFor", { name: secret?.name ?? "" })} lines={secret && [{ label: t("admin.key"), value: secret.key }]} note={t("admin.sensors.keyNote")} onDone={() => setSecret(null)} />
    </View>
  );
}

const tellFailed = (title: string) => tell({ tone: "danger", icon: "critical", title });

/** The admin only needs to know whether the box works, not what it measures. */
function stateOfBox(s: Sensor): { text: "off" | "never" | "working" | "notSending"; tone: Tone; icon: IconName } {
  if (!s.isActive) return { text: "off", tone: "plain", icon: "off" };
  if (!s.latest) return { text: "never", tone: "warning", icon: "stressed" };
  return minutesSince(s.latest.measuredAt) <= SENSOR_QUIET_MINUTES ? { text: "working", tone: "success", icon: "healthy" } : { text: "notSending", tone: "warning", icon: "stressed" };
}

function AddSheet({ farms, parcels, onClose, onMade }: { farms: FarmRow[]; parcels: ParcelRow[]; onClose: () => void; onMade: (made: Secret) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [farmId, setFarmId] = useState<string | null>(farms.length === 1 ? farms[0].id : null);
  const [parcelId, setParcelId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const add = async () => {
    if (!parcelId) return;
    setBusy(true);
    setFailed(false);
    try {
      onMade({ name: name.trim(), key: (await adminRepo.createSensor(parcelId, name)).deviceKey });
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={t("admin.sensors.add")} onClose={onClose}>
      <TextField label={t("admin.sensors.name")} value={name} onChangeText={setName} maxLength={60} placeholder={t("admin.sensors.namePlaceholder")} />
      <PickField
        label={t("admin.person.farm")}
        placeholder={t("admin.person.chooseFarm")}
        value={farmId}
        onChange={(v) => {
          setFarmId(v);
          setParcelId(null);
        }}
        choices={farms.map((f) => ({ value: f.id, label: f.name }))}
      />
      {farmId ? (
        <PickField
          label={t("admin.person.parcel")}
          placeholder={t("admin.sensors.chooseParcel")}
          value={parcelId}
          onChange={setParcelId}
          choices={parcels
            .filter((p) => p.farmId === farmId)
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
            .map((p) => ({ value: p.id, label: p.name }))}
        />
      ) : null}
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      <ButtonRow>
        <Button label={busy ? t("admin.saving") : t("admin.sensors.addButton")} onPress={() => void add()} disabled={!parcelId || !name.trim() || busy} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}

function BoxSheet({ box, onClose, onChanged, onKey }: { box: Sensor; onClose: () => void; onChanged: () => Promise<void>; onKey: (secret: Secret) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(box.name);
  const [english, setEnglish] = useState<string | null>(null); // null = the app's own English
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const shownEnglish = english ?? nameToEnglish(name);

  const run = async (work: () => Promise<unknown>, close = false) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
      await onChanged();
      if (close) onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    await adminRepo.renameSensor(box.id, name);
    await nameFixesRepo.save(name, shownEnglish);
  };
  // The question is a window of its own, so this one closes first.
  const ask = (question: Parameters<typeof askFirst>[0]) => {
    onClose();
    askFirst(question);
  };
  return (
    <Sheet visible title={box.name} onClose={onClose}>
      <SwitchRow label={t("admin.sensors.active")} value={box.isActive} onChange={(on) => void run(() => adminRepo.setSensorActive(box.id, on))} />
      <TextField label={t("admin.sensors.name")} value={name} onChangeText={setName} maxLength={60} />
      <EnglishNameField value={shownEnglish} onChangeText={setEnglish} />
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      <ButtonRow>
        <Button label={t("admin.save")} onPress={() => void run(save, true)} disabled={busy || !name.trim() || (name === box.name && english === null)} />
      </ButtonRow>
      <ButtonRow>
        <Button
          label={t("admin.sensors.newKey")}
          icon="key"
          kind="secondary"
          disabled={busy}
          onPress={() =>
            ask({
              tone: "warning",
              icon: "key",
              title: t("admin.sensors.newKey"),
              body: t("admin.sensors.newKeyConfirm"),
              yes: t("admin.sensors.newKey"),
              onYes: () => void adminRepo.newSensorKey(box.id).then((key) => onKey({ name: box.name, key }), () => tellFailed(t("admin.person.failed"))),
            })
          }
        />
        <Button
          label={t("admin.sensors.delete")}
          icon="remove"
          kind="dangerQuiet"
          disabled={busy}
          onPress={() =>
            ask({
              tone: "danger",
              icon: "remove",
              title: t("admin.sensors.delete"),
              body: t("admin.sensors.deleteConfirm", { name: box.name }),
              yes: t("admin.sensors.delete"),
              onYes: () => void adminRepo.deleteSensor(box.id).then(onChanged, () => tellFailed(t("admin.person.failed"))),
            })
          }
        />
      </ButtonRow>
    </Sheet>
  );
}
