// Moderator home: how many parcels have a problem, and the farms they follow, the worst first.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { useWide } from "@/lib/useWide";
import { FarmCard } from "./components/FarmCard";
import { TrialNote } from "./components/TrialNote";
import { badParcels, groupFarms } from "./farms";

export function ModeratorHomeScreen() {
  const { t } = useTranslation();
  const wide = useWide();
  const { data: fields = [], isPending, isError, refetch, isRefetching } = useFields();
  const farms = useMemo(() => {
    const bad = (parcels: typeof fields) => badParcels(parcels, "today").length;
    return groupFarms(fields).sort((a, b) => bad(b.parcels) - bad(a.parcels)); // equal ones stay in name order
  }, [fields]);

  const worse = fields.filter((f) => f.worse).length;

  return (
    <RolePage
      over={t("top.moderator.over")}
      sub={worse > 0 ? t("moderator.gotWorse", { count: worse }) : undefined}
      title={
        isPending ? t("top.loading") : isError ? t("tabs.farms") : farms.length === 0 ? t("top.welcome") : t("top.moderator.bad", { count: badParcels(fields, "today").length })
      }
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
    >
      {isPending ? (
        <Skeleton height={260} />
      ) : isError ? (
        <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />
      ) : farms.length === 0 ? (
        <StateMessage icon="fields" title={t("moderator.emptyTitle")} body={t("moderator.emptyBody")} />
      ) : (
        <>
          <View style={wide ? { flexDirection: "row", flexWrap: "wrap", gap: space.lg } : { gap: space.lg }}>
            {farms.map((farm) => (
              <View key={farm.id} style={wide ? { flexGrow: 1, flexBasis: 340, maxWidth: 460 } : null}>
                <FarmCard farm={farm} />
              </View>
            ))}
          </View>
          <TrialNote parcels={fields} />
        </>
      )}
    </RolePage>
  );
}
