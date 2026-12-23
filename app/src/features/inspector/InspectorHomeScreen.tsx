// Inspector home. One farm: that farm's map straight away. Several: a card per farm, with a bar of
// how many of his parcels need a report, wait for review, are approved or must be redone.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { FarmCards, type Bar } from "@/features/moderator/FarmCards";
import { groupFarms, type Farm } from "@/features/moderator/farms";
import { InspectorFarmScreen } from "./InspectorFarmScreen";
import { useMyRequests } from "./hooks";
import { REQUEST_STATUSES } from "./inspectionsRepo";
import { REQUEST_STYLE, requestForParcel } from "./requestStyle";

export function InspectorHomeScreen() {
  const { t } = useTranslation();
  const fields = useFields();
  const requests = useMyRequests();
  const farms = useMemo(() => groupFarms(fields.data ?? []), [fields.data]);

  if (farms.length === 1) return <InspectorFarmScreen farmId={farms[0].id} embedded />;

  const bar = (farm: Farm): Bar => ({
    caption: t("inspect.reportsBar"),
    parts: REQUEST_STATUSES.map((st) => {
      const n = farm.parcels.filter((p) => requestForParcel(requests.data ?? [], p.id)?.status === st).length;
      return { key: st, color: REQUEST_STYLE[st].solid, value: n, text: `${t(`inspect.state.${st}`)}: ${n}` };
    }).filter((p) => p.value > 0),
  });

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.page }}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={fields.isRefetching || requests.isRefetching}
            onRefresh={() => {
              void fields.refetch();
              void requests.refetch();
            }}
          />
        }
      >
        <AppText variant="title" accessibilityRole="header">
          {t("inspect.homeTitle")}
        </AppText>
        {fields.isPending ? (
          <View style={{ height: 260, borderRadius: radius.card, backgroundColor: colors.placeholder }} />
        ) : fields.isError ? (
          <StateMessage icon="offline" title={t("inspect.loadErrorTitle")} body={t("inspect.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void fields.refetch()} />
        ) : farms.length === 0 ? (
          <StateMessage icon="fields" title={t("inspect.noParcelsTitle")} body={t("inspect.noParcelsBody")} />
        ) : (
          <FarmCards farms={farms} bar={bar} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

