// Admin, after approving a report: should the crop the inspector saw become the parcel's recorded crop?
// Approving never changes it by itself. "Not now" keeps an "Update the crop" button on the report, and an
// update can be undone while it is the parcel's latest crop change.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import { ChoiceChips } from "@/components/Form";
import { Banner } from "@/components/Label";
import { Card } from "@/components/List";
import { Sheet, showToast } from "@/components/Popup";
import { space } from "@/constants/theme";
import type { Field } from "@/features/fields/types";
import { useCrops } from "@/features/inspector/hooks";
import type { Inspection } from "@/features/inspector/inspectionsRepo";
import { dayAndTime } from "@/lib/dates";
import { adminRepo, type CropResult } from "./adminRepo";

export const useCropChange = (reportId: string, wanted: boolean) => useQuery({ queryKey: ["admin", "cropChange", reportId], queryFn: () => adminRepo.cropChangeOf(reportId), enabled: wanted });

function useDone() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  return async (crop: string, result: CropResult | "queued") => {
    showToast({ text: result === "queued" ? t("queue.kept") : t(`admin.crop.${result}`, { crop }) });
    for (const key of ["admin", "fields", "inspections"]) await queryClient.invalidateQueries({ queryKey: [key] });
  };
}

export function CropQuestion({ report, field, justApproved, onClose }: { report: Inspection; field: Field; justApproved: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const crops = useCrops().data ?? [];
  const nameOf = useCropName();
  const done = useDone();
  const seen = [report.cropId ?? NOTHING_PLANTED, ...(report.secondCropId === null ? [] : [report.secondCropId])];
  const [picked, setPicked] = useState<number | null>(seen.length === 1 ? seen[0] : null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const recorded = t(`crop.${field.crop}`);
  const none = picked === NOTHING_PLANTED;
  const name = picked === null ? "" : nameOf(crops, picked);

  const take = async () => {
    if (picked === null) return;
    setBusy(true);
    setFailed(false);
    try {
      await done(name, await adminRepo.takeCrop(report.id, report.parcelName, none ? null : picked));
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={seen.length > 1 ? t("admin.crop.which") : none ? t("admin.crop.noneTitle") : t(justApproved ? "admin.crop.askApproved" : "admin.crop.ask", { crop: name })} onClose={onClose}>
      <AppText variant="secondary">{seen.length > 1 ? t("admin.crop.one") : none ? t("admin.crop.noneBody") : t("admin.crop.body", { crop: recorded })}</AppText>
      {seen.length > 1 ? <ChoiceChips value={picked} onChange={setPicked} choices={seen.map((c) => ({ value: c, label: nameOf(crops, c) }))} /> : null}
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      <ButtonRow>
        <Button label={none ? t("admin.crop.setNone") : picked === null ? t("admin.crop.pick") : t("admin.crop.change", { crop: name })} kind={none ? "danger" : "primary"} onPress={() => void take()} disabled={busy || picked === null} />
      </ButtonRow>
      <ButtonRow>
        <Button label={none ? t("admin.crop.keep") : t("admin.crop.notNow", { crop: recorded })} kind="quiet" onPress={onClose} />
      </ButtonRow>
    </Sheet>
  );
}

/** On an approved report: what became of the crop. */
export function CropAfter({ report, field, different, onAsk }: { report: Inspection; field: Field; different: boolean; onAsk: () => void }) {
  const { t, i18n } = useTranslation();
  const crops = useCrops().data ?? [];
  const nameOf = useCropName();
  const done = useDone();
  const change = useCropChange(report.id, true).data;
  const [failed, setFailed] = useState(false);
  if (!change) return different ? <Button label={t("admin.crop.update")} icon="manage" kind="secondary" inline onPress={onAsk} /> : null;
  const [from, to] = [change.from, change.to].map((c) => nameOf(crops, c ?? NOTHING_PLANTED));
  const undo = async () => {
    setFailed(false);
    try {
      await done(from, await adminRepo.undoCrop(change.id, report.parcelName));
    } catch {
      setFailed(true);
    }
  };
  return (
    <Card>
      <View style={{ gap: space.xs }}>
        <AppText variant="bodyStrong">{t("admin.crop.changed", { from, to })}</AppText>
        <AppText variant="secondary">{t("admin.crop.changedBy", { name: change.madeBy ?? "", when: dayAndTime(change.madeAt, i18n.language) })}</AppText>
      </View>
      {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      {change.canUndo ? (
        <Button label={t("admin.crop.undo", { crop: from })} icon="redo" kind="secondary" inline onPress={() => void undo()} />
      ) : (
        <AppText variant="caption">{t("admin.crop.cannotUndo", { crop: t(`crop.${field.crop}`) })}</AppText>
      )}
    </Card>
  );
}
