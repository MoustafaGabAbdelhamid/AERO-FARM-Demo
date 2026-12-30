// Before the phone asks for permission, the app says why, with an example. Once; later it is in Account.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/features/auth/authStore";
import { pushState, registerForPush } from "@/lib/push";
import "@/lib/storageSetup";
import { AppText } from "./AppText";
import { Button, ButtonRow } from "./Button";
import { Lead, List, ListRow } from "./List";
import { Sheet } from "./Popup";

const ASKED = "aerofarm.push.asked";

export function PushAsk() {
  const { profile } = useAuth();
  const role = profile?.role;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (role !== "farm_owner" && role !== "inspector") return;
    if (globalThis.localStorage?.getItem(ASKED)) return;
    void pushState().then((s) => s === "ask" && setOpen(true));
  }, [role]);
  if (role !== "farm_owner" && role !== "inspector") return null;
  return (
    <PushSheet
      role={role}
      visible={open}
      onClose={() => {
        globalThis.localStorage?.setItem(ASKED, "yes");
        setOpen(false);
      }}
    />
  );
}

export function PushSheet({ role, visible, onClose }: { role: "farm_owner" | "inspector"; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} title={t(`push.${role}.title`)} onClose={onClose}>
      <AppText variant="secondary">{t(`push.${role}.body`)}</AppText>
      <List>
        <ListRow title={t(`push.${role}.example`)} sub={t(`push.${role}.exampleBody`)} lead={<Lead icon="alerts" />} />
      </List>
      <AppText variant="caption">{t("push.next")}</AppText>
      <ButtonRow>
        <Button
          label={t("push.on")}
          onPress={() => {
            onClose();
            void registerForPush({ ask: true });
          }}
        />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("push.notNow")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}
