// On a parcel's page for moderators: whether each owner acted on the newest alert, and the approved reports.
// Both only to read.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import type { IconName } from "@/components/Icon";
import { Lead, List, ListRow, type Tone } from "@/components/List";
import { Thumbnail } from "@/components/Photo";
import { space } from "@/constants/theme";
import { useCropName, NOTHING_PLANTED } from "@/components/CropSheet";
import { useCrops } from "@/features/inspector/hooks";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { shortDate } from "@/lib/dates";
import { useOwnerActions, type OwnerAction } from "../useOwnerActions";

export const useApprovedReports = (parcelId: string) =>
  useQuery({
    queryKey: ["inspections", "approved", parcelId],
    queryFn: async () => (await inspectionsRepo.list()).filter((r) => r.parcelId === parcelId && r.review === "approved"),
  });

const look = (o: OwnerAction): { icon: IconName; tone: Tone } => (!o.since ? { icon: "account", tone: "plain" } : o.doneAt ? { icon: "gotIt", tone: "success" } : o.betterAt ? { icon: "healthy", tone: "success" } : { icon: "alerts", tone: "warning" });

export function OwnersAndReports({ parcelId }: { parcelId: string }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const nameOf = useCropName();
  const crops = useCrops().data ?? [];
  const owners = useOwnerActions(parcelId).data;
  const reports = useApprovedReports(parcelId).data;
  const day = (iso: string) => shortDate(iso.slice(0, 10), 0, i18n.language);
  const said = (o: OwnerAction) =>
    !o.since ? t("acted.none") : o.doneAt ? t("acted.done", { date: day(o.doneAt) }) : o.betterAt ? t("acted.better", { date: day(o.betterAt) }) : t("acted.open", { date: day(o.since) });
  return (
    <>
      {owners ? (
        <View style={{ gap: space.md }}>
          <AppText variant="section" accessibilityRole="header">
            {t("acted.title")}
          </AppText>
          {owners.length === 0 ? (
            <AppText variant="secondary">{t("moderator.noOwner")}</AppText>
          ) : (
            <List>
              {owners.map((o, i) => (
                <ListRow key={i} title={o.name} sub={said(o)} lead={<Lead {...look(o)} />} />
              ))}
            </List>
          )}
        </View>
      ) : null}
      {reports && reports.length > 0 ? (
        <View style={{ gap: space.md }}>
          <AppText variant="section" accessibilityRole="header">
            {t("acted.reports")}
          </AppText>
          <List>
            {reports.map((r) => (
              <ListRow
                key={r.id}
                title={t("acted.seen", { crop: nameOf(crops, r.cropId ?? NOTHING_PLANTED) })}
                sub={[r.inspectorName, day(r.photoDate)].filter(Boolean).join(" · ")}
                lead={<Thumbnail path={r.photoPaths[0]} />}
                onPress={() => router.push({ pathname: "/approved/[id]", params: { id: r.id } })}
              />
            ))}
          </List>
        </View>
      ) : null}
    </>
  );
}
