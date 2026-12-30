// Moderator home: how many parcels have a problem, and the farms and parcels they were given.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { needsAttention } from "@/constants/labels";
import { useFields } from "@/features/fields/hooks";
import { FarmCards } from "./FarmCards";
import { groupFarms } from "./farms";

export function ModeratorHomeScreen() {
  const { t } = useTranslation();
  const { data: fields, isPending, isError, refetch, isRefetching } = useFields();
  const farms = useMemo(() => groupFarms(fields ?? []), [fields]);
  const bad = (fields ?? []).filter((f) => needsAttention(f.status.today)).length;

  return (
    <RolePage
      over={t("top.moderator.over")}
      title={isPending ? t("top.loading") : isError ? t("tabs.farms") : farms.length === 0 ? t("top.welcome") : t("top.moderator.bad", { count: bad })}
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
        <FarmCards farms={farms} />
      )}
    </RolePage>
  );
}
