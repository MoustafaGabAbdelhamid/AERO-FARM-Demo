// Inspector home: the requests as a list. What to do comes first (redo, then new), then what was sent.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { StatusLabel } from "./StatusLabel";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { middleOf } from "@/features/moderator/components/farmMapShared";
import { shortDate } from "@/lib/dates";
import { distanceM } from "@/lib/geo";
import { useLastPosition } from "@/lib/position";
import { useMyRequests } from "./hooks";
import type { ReportRequest } from "./inspectionsRepo";
import { byWhatIsFirst, isToDo, squareNumbers } from "./requestStyle";

export function InspectorHomeScreen() {
  const { t } = useTranslation();
  const { data = [], isPending, isError, refetch, isRefetching } = useMyRequests();
  const requests = [...data].sort(byWhatIsFirst);
  const numbers = squareNumbers(data);
  const toDo = requests.filter(isToDo);
  const sent = requests.filter((r) => !isToDo(r));

  return (
    <RolePage
      over={t("top.inspector.over")}
      title={isPending ? t("top.loading") : isError ? t("tabs.inspect") : t("top.inspector.visits", { count: toDo.length })}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
    >
      {isPending ? (
        <Skeleton height={260} />
      ) : isError ? (
        <StateMessage icon="offline" title={t("inspect.loadErrorTitle")} body={t("inspect.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />
      ) : requests.length === 0 ? (
        <StateMessage icon="report" title={t("inspect.noneTitle")} body={t("inspect.noneBody")} />
      ) : (
        <>
          <Part title={t("inspect.toDo")} requests={toDo} numbers={numbers} />
          <Part title={t("inspect.doneList")} requests={sent} numbers={numbers} />
        </>
      )}
    </RolePage>
  );
}

/** "320 m away" or "2.4 km away", if the phone may know where it is. */
function useDistance() {
  const { t } = useTranslation();
  const me = useLastPosition();
  return (r: ReportRequest) => {
    if (!me || !r.square) return null;
    const m = distanceM(me, middleOf(r.square));
    return m < 950 ? t("inspect.awayM", { m: Math.round(m / 10) * 10 }) : t("inspect.away", { km: m < 9950 ? (m / 1000).toFixed(1) : Math.round(m / 1000) });
  };
}

function Part({ title, requests, numbers }: { title: string; requests: ReportRequest[]; numbers: Map<string, number> }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const distance = useDistance();
  if (requests.length === 0) return null;
  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {title}
      </AppText>
      <List>
        {requests.map((r) => (
          <ListRow
            key={r.id}
            title={r.parcelName}
            sub={[
              r.square ? t("inspect.squareN", { n: numbers.get(r.id) }) : t("inspect.wholeParcel"),
              r.farmName,
              isToDo(r) ? distance(r) : null,
              t("inspect.askedOn", { date: shortDate(r.requestedAt.slice(0, 10), 0, i18n.language) }),
            ]
              .filter(Boolean)
              .join(" · ")}
            lead={
              r.status === "rejected" ? <Lead icon="redo" tone="danger" size={48} /> : r.status === "waiting" ? <Lead icon="notFound" size={48} /> : <Lead icon={r.status === "cancelled" ? "close" : "report"} tone="plain" size={48} />
            }
            labels={<StatusLabel status={r.status} />}
            onPress={() => router.push({ pathname: "/inspect/[id]", params: { id: r.id } })}
          />
        ))}
      </List>
    </View>
  );
}
