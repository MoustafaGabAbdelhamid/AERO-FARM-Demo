// Moderator home: how many parcels have a problem, and the farms they follow, the worst first.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { useFields } from "@/features/fields/hooks";
import { FarmCard } from "./components/FarmCard";
import { TrialNote } from "./components/TrialNote";
import { badParcels, groupFarms } from "./farms";

export function ModeratorHomeScreen() {
  const { t } = useTranslation();
  const { data: fields = [], isPending, isError, refetch, isRefetching } = useFields();
  const farms = useMemo(() => {
    const bad = (parcels: typeof fields) => badParcels(parcels, "today").length;
    return groupFarms(fields).sort((a, b) => bad(b.parcels) - bad(a.parcels)); // equal ones stay in name order
  }, [fields]);

  return (
    <RolePage
      over={t("top.moderator.over")}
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
          {farms.map((farm) => (
            <FarmCard key={farm.id} farm={farm} />
          ))}
          <TrialNote parcels={fields} />
        </>
      )}
    </RolePage>
  );
}
