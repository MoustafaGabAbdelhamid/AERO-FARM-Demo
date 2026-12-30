// This version may no longer send anything. It can still show everything.
import * as Updates from "expo-updates";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";

import { Button, ButtonRow } from "./Button";
import { FullPage } from "./FullPage";
import { Banner } from "./Label";

async function update() {
  if (Platform.OS === "web") return window.location.reload();
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}

export function UpdateNeeded({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <FullPage icon="refresh" title={t("update.title")} body={t("update.body")}>
      {failed ? <Banner tone="warning" title={t("update.failed")} /> : null}
      <ButtonRow>
        <Button
          label={busy ? t("top.loading") : t("update.now")}
          disabled={busy}
          onPress={() => {
            setBusy(true);
            setFailed(false);
            update().catch(() => {
              setFailed(true);
              setBusy(false);
            });
          }}
        />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("update.look")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </FullPage>
  );
}
