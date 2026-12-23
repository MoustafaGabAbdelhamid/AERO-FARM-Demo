// Moderator home ("Farms"): one card per farm he follows, each with the farm on a small map and a
// bar of how much of it is in each condition this week. Tap a farm to open its map and details.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { FarmCards } from "./FarmCards";
import { groupFarms } from "./farms";

export function ModeratorHomeScreen() {
  const { t } = useTranslation();
  const { data: fields, isPending, isError, refetch, isRefetching } = useFields();
  const farms = useMemo(() => groupFarms(fields ?? []), [fields]);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.page }}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1, paddingBottom: space.xxl }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
      >
        <View style={{ gap: space.xs }}>
          <AppText variant="title" accessibilityRole="header">
            {t("farms.title")}
          </AppText>
        </View>

        {isPending ? (
          <View style={{ height: 260, borderRadius: radius.card, backgroundColor: colors.placeholder }} />
        ) : isError ? (
          <StateMessage
            icon="offline"
            title={t("home.errorTitle")}
            body={t("home.errorBody")}
            actionLabel={t("common.retry")}
            onAction={refetch}
          />
        ) : farms.length === 0 ? (
          <StateMessage icon="fields" title={t("moderator.emptyTitle")} body={t("moderator.emptyBody")} />
        ) : (
          <FarmCards farms={farms} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
