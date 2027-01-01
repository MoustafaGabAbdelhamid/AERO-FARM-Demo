// Moderator: an approved report: its photos, the crop seen, the note, who and when. Only to read.
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { NOTHING_PLANTED, useCropName } from "@/components/CropSheet";
import { Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { Photo } from "@/components/Photo";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { useCrops } from "@/features/inspector/hooks";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { dayAndTime } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useColors } from "@/lib/settings";

export function ApprovedReportScreen({ id }: { id: string }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const nameOf = useCropName();
  const crops = useCrops().data ?? [];
  const list = useQuery({ queryKey: ["inspections", "all"], queryFn: () => inspectionsRepo.list() });
  const report = list.data?.find((r) => r.id === id && r.review === "approved");
  if (list.isPending) return <LoadingScreen />;
  if (list.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />;
  if (!report) return <StateMessage icon="notFound" title="" body={t("admin.photos.notFound")} />;
  const seen = [report.cropId ?? NOTHING_PLANTED, ...(report.secondCropId === null ? [] : [report.secondCropId])];
  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
      <Stack.Screen options={{ title: t("acted.approved") }} />
      <AppText variant="title" accessibilityRole="header" style={{ fontSize: 26 }}>
        {report.parcelName}
      </AppText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {report.photoPaths.map((path, n) => (
          <Photo key={path} path={path} label={t("admin.photos.photoOf", { parcel: shown(report.parcelName), n: n + 1 })} />
        ))}
      </View>
      <List>
        <ListRow title={t("acted.cropSeen")} sub={seen.map((c) => nameOf(crops, c)).join(" · ")} lead={<Lead icon="fields" />} />
        <ListRow title={report.inspectorName ?? ""} sub={t("admin.photos.made", { when: dayAndTime(report.photoDate, i18n.language) })} lead={<Lead icon="account" />} />
      </List>
      {report.note ? (
        <View style={{ gap: space.xs }}>
          <AppText variant="bodyStrong">{t("acted.note")}</AppText>
          <AppText variant="body" raw>
            {report.note}
          </AppText>
        </View>
      ) : null}
    </ScrollView>
  );
}
