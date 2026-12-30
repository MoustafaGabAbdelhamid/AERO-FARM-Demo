// Farm owner home: how many parcels need them, then one farm's map and parcels, or a card per farm.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { FarmCards } from "@/features/moderator/FarmCards";
import { FarmDetail } from "@/features/moderator/FarmScreen";
import { groupFarms } from "@/features/moderator/farms";
import { shortDate } from "@/lib/dates";
import { useFields } from "./hooks";
import { ownerSentence } from "./topSentence";

export function FieldsHomeScreen() {
  const { t, i18n } = useTranslation();
  const { data: fields, isPending, isError, refetch, isRefetching } = useFields();
  const farms = useMemo(() => groupFarms(fields ?? []), [fields]);
  const newest = (fields ?? []).map((f) => f.updatedAt).sort().at(-1);

  return (
    <RolePage
      title={isPending ? t("top.loading") : isError ? t(farms.length > 1 ? "tabs.myFarms" : "tabs.myFarm") : ownerSentence(t, fields)}
      sub={newest ? t("top.owner.newest", { date: shortDate(newest, 0, i18n.language) }) : undefined}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
    >
      {isPending ? (
        <Skeleton height={260} />
      ) : isError ? (
        <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />
      ) : farms.length === 0 ? (
        <StateMessage icon="fields" title={t("home.emptyTitle")} body={t("home.emptyBody")} />
      ) : farms.length === 1 ? (
        <FarmDetail farm={farms[0]} />
      ) : (
        <FarmCards farms={farms} />
      )}
    </RolePage>
  );
}
