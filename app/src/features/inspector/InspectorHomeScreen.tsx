// Inspector home. One farm: that farm's map straight away. Several: a card per farm, with a bar of
// how many of his reports are still needed, wait for review, are approved or must be redone.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { useFields } from "@/features/fields/hooks";
import { FarmCards, type Bar } from "@/features/moderator/FarmCards";
import { groupFarms, type Farm } from "@/features/moderator/farms";
import { InspectorFarm } from "./InspectorFarmScreen";
import { useMyRequests } from "./hooks";
import { REQUEST_STATUSES } from "./inspectionsRepo";
import { REQUEST_STYLE } from "./requestStyle";

export function InspectorHomeScreen() {
  const { t } = useTranslation();
  const fields = useFields();
  const requests = useMyRequests();
  const farms = useMemo(() => groupFarms(fields.data ?? []), [fields.data]);

  const bar = (farm: Farm): Bar => ({
    caption: t("inspect.reportsBar"),
    parts: REQUEST_STATUSES.map((st) => {
      const n = (requests.data ?? []).filter((r) => r.farmId === farm.id && r.status === st).length;
      return { key: st, color: REQUEST_STYLE[st].solid, value: n, text: `${t(`inspect.state.${st}`)}: ${n}` };
    }).filter((p) => p.value > 0),
  });

  const toVisit = (requests.data ?? []).filter((r) => r.status === "waiting" || r.status === "rejected").length;
  const pending = fields.isPending || requests.isPending;
  const failed = fields.isError || requests.isError;
  const refresh = () => {
    void fields.refetch();
    void requests.refetch();
  };

  return (
    <RolePage
      over={t("top.inspector.over")}
      title={pending ? t("top.loading") : failed ? t("tabs.inspect") : farms.length === 0 ? t("top.welcome") : t("top.inspector.visits", { count: toVisit })}
      refreshing={fields.isRefetching || requests.isRefetching}
      onRefresh={refresh}
    >
      {pending ? (
        <Skeleton height={260} />
      ) : failed ? (
        <StateMessage icon="offline" title={t("inspect.loadErrorTitle")} body={t("inspect.loadErrorBody")} actionLabel={t("common.retry")} onAction={refresh} />
      ) : farms.length === 0 ? (
        <StateMessage icon="fields" title={t("inspect.noParcelsTitle")} body={t("inspect.noParcelsBody")} />
      ) : farms.length === 1 ? (
        <InspectorFarm farm={farms[0]} />
      ) : (
        <FarmCards farms={farms} bar={bar} />
      )}
    </RolePage>
  );
}
