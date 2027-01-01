// "Why not?": the admin declines a suggestion with a reason the moderator reads.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonRow } from "@/components/Button";
import { TextField } from "@/components/Form";
import { Banner } from "@/components/Label";
import { Sheet, showToast } from "@/components/Popup";
import { suggestionsRepo, type Suggestion } from "@/features/moderator/suggestionsRepo";

/** Open while a suggestion is given. Give it the suggestion's id as its key, so each starts empty. */
export function DeclineSheet({ suggestion, onClose, onDeclined }: { suggestion: Suggestion | null; onClose: () => void; onDeclined?: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const decline = async () => {
    if (!suggestion) return;
    setBusy(true);
    setFailed(false);
    try {
      await suggestionsRepo.decline(suggestion, reason);
      showToast({ text: t("suggest.declinedToast") });
      onClose();
      onDeclined?.();
      await queryClient.invalidateQueries({ queryKey: ["suggestions"] });
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };
  return (
    <Sheet visible={!!suggestion} title={t("suggest.whyNot")} onClose={onClose}>
      <TextField label={t("suggest.whyNotLabel", { name: suggestion?.madeBy ?? "" })} value={reason} onChangeText={setReason} maxLength={300} multiline />
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      <ButtonRow>
        <Button label={t("suggest.sendDecline")} kind="danger" onPress={() => void decline()} disabled={busy || !reason.trim()} />
      </ButtonRow>
      <ButtonRow>
        <Button label={t("common.goBack")} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}
