// Farm owner home. One farm: that farm's screen straight away (map of his parcels, then what to do
// today). Several farms: a card per farm; tapping one opens its screen.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText } from "@/components/AppText";
import { StateMessage } from "@/components/StateMessage";
import { colors, radius, space } from "@/constants/theme";
import { FarmCards } from "@/features/moderator/FarmCards";
import { FarmScreen } from "@/features/moderator/FarmScreen";
import { groupFarms } from "@/features/moderator/farms";
import { useFields } from "./hooks";

export function FieldsHomeScreen() {
  const { t } = useTranslation();
  const { data: fields, isPending, isError, refetch, isRefetching } = useFields();
  const farms = useMemo(() => groupFarms(fields ?? []), [fields]);

  if (farms.length === 1) return <FarmScreen farmId={farms[0].id} embedded />;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.page }}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
      >
        <AppText variant="title" accessibilityRole="header" style={{ marginBottom: space.xs }}>
          {t("farms.ownerTitle")}
        </AppText>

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
          <StateMessage icon="fields" title={t("home.emptyTitle")} body={t("home.emptyBody")} />
        ) : (
          <FarmCards farms={farms} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
