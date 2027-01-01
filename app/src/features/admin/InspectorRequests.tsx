// Admin, on an inspector's page: the reports asked from them and how far each one is. Tap one to open it.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { List, ListRow } from "@/components/List";
import { space } from "@/constants/theme";
import { inspectionsRepo } from "@/features/inspector/inspectionsRepo";
import { squareNumbers } from "@/features/inspector/requestStyle";
import { StatusLabel } from "@/features/inspector/StatusLabel";

export const useRequestsOf = (inspectorId: string) => useQuery({ queryKey: ["requests", "of", inspectorId], queryFn: () => inspectionsRepo.requests({ inspectorId }) });

export function InspectorRequests({ inspectorId, hasAccess }: { inspectorId: string; hasAccess: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const requests = useRequestsOf(inspectorId).data ?? [];
  const numbers = squareNumbers(requests);

  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.requests.title")}
      </AppText>
      {hasAccess ? null : <AppText variant="secondary">{t("admin.requests.noAccess")}</AppText>}
      {requests.length === 0 ? (
        <AppText variant="secondary">{t("admin.requests.none")}</AppText>
      ) : (
        <List>
          {requests.map((r) => (
            <ListRow
              key={r.id}
              title={r.parcelName}
              sub={[numbers.has(r.id) ? t("inspect.squareN", { n: numbers.get(r.id) }) : t("inspect.wholeParcel"), r.farmName, t("admin.requests.photos", { count: r.photosNeeded })].join(" · ")}
              labels={<StatusLabel status={r.status} forAdmin />}
              onPress={() => router.push({ pathname: "/admin/request/[id]", params: { id: r.id } })}
            />
          ))}
        </List>
      )}
    </View>
  );
}
