// Moderator home. On a phone: how many parcels have a problem, and the farms they follow, the worst first.
// On a computer: the dashboard, and the farms have a page of their own.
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
import { ModeratorDashboard } from "./ModeratorDashboard";
import { TrialNote } from "./components/TrialNote";
import { badParcels, groupFarms } from "./farms";

/** The farms, the worst first. */
function useWorstFarms() {
  const query = useFields();
  const { data } = query;
  const farms = useMemo(() => {
    const bad = (parcels: NonNullable<typeof data>) => badParcels(parcels, "today").length;
    return groupFarms(data ?? []).sort((a, b) => bad(b.parcels) - bad(a.parcels)); // equal ones stay in name order
  }, [data]);
  return { ...query, fields: data ?? [], farms };
}

export function ModeratorHomeScreen() {
  const { t } = useTranslation();
  const wide = useWide();
  const { fields, farms, isPending, isError, refetch, isRefetching } = useWorstFarms();

  const worse = fields.filter((f) => f.worse).length;

  // A computer has room for a dashboard; with nothing to show it says the same as a phone.
  if (wide && farms.length > 0) return <ModeratorDashboard fields={fields} farms={farms} />;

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
          <View style={{ gap: space.lg }}>
            {farms.map((farm) => (
              <FarmCard key={farm.id} farm={farm} />
            ))}
          </View>
          <TrialNote parcels={fields} />
        </>
      )}
    </RolePage>
  );
}

export function ModeratorFarmsScreen() {
  const { t } = useTranslation();
  const { fields, farms, isPending } = useWorstFarms();
  return (
    <RolePage title={t("tabs.farms")}>
      {isPending ? (
        <Skeleton height={260} />
      ) : farms.length === 0 ? (
        <StateMessage icon="fields" title={t("moderator.emptyTitle")} body={t("moderator.emptyBody")} />
      ) : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.lg }}>
            {farms.map((farm) => (
              <View key={farm.id} style={{ flexGrow: 1, flexBasis: 340, maxWidth: 460 }}>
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
