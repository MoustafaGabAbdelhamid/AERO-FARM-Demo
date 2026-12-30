// What the inspector sent for a request: its photos, crop, note and times. It can't be changed any more.
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import { Lead, List, ListRow } from "@/components/List";
import { Photo } from "@/components/Photo";
import { space } from "@/constants/theme";
import { dayAndTime } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useOutbox } from "@/lib/offline/outbox";
import { useCrops } from "./hooks";
import { inspectionsRepo, type ReportRequest } from "./inspectionsRepo";

export function SentReport({ request }: { request: ReportRequest }) {
  const { t, i18n } = useTranslation();
  const nameOf = useCropName();
  const crops = useCrops().data ?? [];
  const sent = useQuery({ queryKey: ["inspections", "all"], queryFn: () => inspectionsRepo.list() }).data?.find((r) => r.requestId === request.id);
  const waiting = useOutbox().find((c) => c.kind === "report" && c.path.includes(request.id));
  const report = sent
    ? { crop: sent.cropId, second: sent.secondCropId, note: sent.note, made: sent.photoDate, arrived: sent.receivedAt, photos: sent.photoPaths }
    : waiting
      ? { crop: waiting.body.crop as number | null, second: waiting.body.secondCrop as number | null, note: waiting.body.note as string, made: waiting.body.madeAt as string, arrived: null, photos: [] }
      : null;
  if (!report) return null;
  const seen = [report.crop ?? NOTHING_PLANTED, ...(report.second === null ? [] : [report.second])].map((c) => nameOf(crops, c)).join(" · ");
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {report.photos.map((path, n) => (
          <Photo key={path} path={path} label={t("admin.photos.photoOf", { parcel: shown(request.parcelName), n: n + 1 })} />
        ))}
      </View>
      <List>
        <ListRow title={t("inspect.cropYouSaw")} sub={seen} lead={<Lead icon="fields" />} />
        <ListRow title={t("admin.photos.made", { when: dayAndTime(report.made, i18n.language) })} sub={report.arrived ? t("inspect.arrived", { when: dayAndTime(report.arrived, i18n.language) }) : undefined} lead={<Lead icon="oldData" />} />
      </List>
      {report.note ? (
        <View style={{ gap: space.xs }}>
          <AppText variant="bodyStrong">{t("inspect.yourNote")}</AppText>
          <AppText variant="body" raw>
            {report.note}
          </AppText>
        </View>
      ) : null}
      <AppText variant="caption">{t("inspect.sentLocked")}</AppText>
    </View>
  );
}
