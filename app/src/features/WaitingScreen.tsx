// The send queue: changes that are only on this phone. They are sent in this order. A refused one stays with its
// reason; where somebody else changed the same thing, the person chooses which one is right.
import { Stack } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button, ButtonRow } from "@/components/Button";
import { NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import { Tag } from "@/components/Label";
import { Card, ChoiceMark, List, ListRow } from "@/components/List";
import { askFirst } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { WaitsTag } from "@/components/WaitsTag";
import { space } from "@/constants/theme";
import { useCrops } from "@/features/inspector/hooks";
import { dayAndTime } from "@/lib/dates";
import { both, shown } from "@/lib/names";
import { flush, outbox, useOutbox, type Change } from "@/lib/offline/outbox";
import { useColors } from "@/lib/settings";

const WHY = ["too_far", "already_sent", "cancelled", "exists", "not_found", "no_access", "already_answered", "cannot_cancel", "cannot_change", "bad_photo", "not_allowed"];

export function WaitingScreen() {
  const colors = useColors();
  const { t } = useTranslation();
  const list = useOutbox();
  const [busy, setBusy] = useState(false);
  const open = list.filter((c) => c.state !== "kept");
  const kept = list.filter((c) => c.state === "kept");
  const send = async () => {
    setBusy(true);
    await flush();
    setBusy(false);
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("queue.title") }} />
      <ScrollView contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        {open.length === 0 ? <StateMessage icon="gotIt" title={t("queue.empty")} body={t("queue.emptyBody")} /> : <AppText variant="secondary">{t("queue.hint")}</AppText>}
        {open.map((c) => (
          <Item key={c.id} change={c} />
        ))}
        {kept.length > 0 ? <AppText variant="caption">{t("queue.untilBackup", { count: kept.length })}</AppText> : null}
      </ScrollView>
      {open.some((c) => c.state === "waiting") ? (
        <BottomBar>
          <Button label={t(busy ? "inspect.saving" : "queue.sendNow")} icon="send" onPress={() => void send()} disabled={busy} />
        </BottomBar>
      ) : null}
    </View>
  );
}

function useTitle() {
  const { t } = useTranslation();
  return (c: Change) => t(`queue.kind.${c.kind}`, { name: shown(c.about) });
}

function Item({ change: c }: { change: Change }) {
  const { t, i18n } = useTranslation();
  const title = useTitle()(c);
  const discard = () =>
    askFirst({ tone: "danger", icon: "close", title: t("queue.discardTitle"), body: title, yes: t("inspect.discard"), onYes: () => void outbox.throwAway(c) });
  const photos = c.photos?.length ?? 0;
  if (c.state === "choose") return <Choose change={c} title={title} />;
  return (
    <Card>
      <View style={{ gap: 4 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption">{[dayAndTime(c.at, i18n.language), photos ? t("admin.requests.photos", { count: photos }) : null].filter(Boolean).join(" · ")}</AppText>
      </View>
      {c.state === "refused" ? (
        <>
          <Tag tone="danger" icon="critical" text={t("queue.refused")} />
          <AppText variant="body">{t(`queue.why.${WHY.includes(c.why ?? "") ? c.why : "other"}`)}</AppText>
          <ButtonRow>
            <Button label={t("inspect.discard")} kind="dangerQuiet" onPress={discard} />
          </ButtonRow>
        </>
      ) : photos && c.sent ? (
        <Tag tone="warning" icon="oldData" text={t("queue.photosSent", { n: c.sent, all: photos })} />
      ) : (
        <WaitsTag />
      )}
    </Card>
  );
}

/** Somebody else changed the same thing first. Nothing is overwritten without asking. */
function Choose({ change: c, title }: { change: Change; title: string }) {
  const { t, i18n } = useTranslation();
  const nameOf = useCropName();
  const crops = useCrops().data ?? [];
  const [mine, setMine] = useState<boolean | null>(null);
  const isCrop = c.kind === "crop";
  const say = (v: unknown) => (isCrop ? nameOf(crops, (v as number | null) ?? NOTHING_PLANTED) : String(v ?? ""));
  const values = { mine: say(isCrop ? c.body.crop : c.body.name), theirs: say(c.theirs?.value) };
  const by = c.theirs?.by ? shown(both(c.theirs.by, c.theirs.byEn)) : t("queue.somebody");
  return (
    <Card>
      <View style={{ gap: 4 }}>
        <AppText variant="section">{t("queue.both")}</AppText>
        <AppText variant="secondary">{title}</AppText>
      </View>
      <List>
        <ListRow role="radio" title={values.mine} sub={t("queue.mine", { when: dayAndTime(c.at, i18n.language) })} lead={<ChoiceMark on={mine === true} one />} selected={mine === true} onPress={() => setMine(true)} />
        <ListRow role="radio" title={values.theirs} sub={t("queue.theirs", { name: by, when: c.theirs?.at ? dayAndTime(c.theirs.at, i18n.language) : "" })} lead={<ChoiceMark on={mine === false} one />} selected={mine === false} onPress={() => setMine(false)} />
      </List>
      <ButtonRow>
        <Button label={mine === null ? t("admin.crop.pick") : t("queue.use", { value: mine ? values.mine : values.theirs })} onPress={() => void (mine ? outbox.useMine(c) : outbox.throwAway(c))} disabled={mine === null} />
      </ButtonRow>
    </Card>
  );
}
