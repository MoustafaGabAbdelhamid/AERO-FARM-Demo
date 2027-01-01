// Inspector home: the requests as a list. What to do comes first (redo, then new), then what was sent.
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Columns } from "@/components/Columns";
import { Banner, Tag } from "@/components/Label";
import { Table } from "@/components/Table";
import { StatusLabel } from "./StatusLabel";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { groupFarms } from "@/features/moderator/farms";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { middleOf } from "@/features/moderator/components/farmMapShared";
import { shortDate } from "@/lib/dates";
import { distanceM } from "@/lib/geo";
import { useLastPosition } from "@/lib/position";
import { WaitsTag } from "@/components/WaitsTag";
import { useDrafts } from "./drafts";
import { useMyRequests } from "./hooks";
import { OwnersToCall } from "./OwnersToCall";
import type { ReportRequest } from "./inspectionsRepo";
import { byWhatIsFirst, isToDo, requestForParcel, squareNumbers, useRequestStyle } from "./requestStyle";

export function InspectorHomeScreen() {
  const { t } = useTranslation();
  const wide = useWide();
  const { data = [], isPending, isError, refetch, isRefetching } = useMyRequests();
  const requests = [...data].sort(byWhatIsFirst);
  const numbers = squareNumbers(data);
  const toDo = requests.filter(isToDo);
  const sent = requests.filter((r) => !isToDo(r) && !r.waits);

  return (
    <RolePage
      over={t("top.inspector.over")}
      title={isPending ? t("top.loading") : isError ? t("tabs.inspect") : t("top.inspector.visits", { count: toDo.length })}
      sub={wide && requests.length > 0 ? t("inspect.onPhone") : undefined} // the reports themselves are made there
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
          {wide ? (
            <WideRequests requests={requests} numbers={numbers} />
          ) : (
            <>
              <Part title={t("queue.notSent")} requests={requests.filter((r) => r.waits)} numbers={numbers} />
              <Part title={t("inspect.toDo")} requests={toDo} numbers={numbers} />
              <Part title={t("inspect.doneList")} requests={sent} numbers={numbers} />
            </>
          )}
        </>
      )}
    </RolePage>
  );
}

/** On a computer: the visits in a table with the chosen one under it, and where it is. */
function WideRequests({ requests, numbers }: { requests: ReportRequest[]; numbers: Map<string, number> }) {
  const requestStyle = useRequestStyle();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const fields = useFields().data ?? [];
  const [chosen, setChosen] = useState<string>();
  const at = requests.find((r) => r.id === chosen) ?? requests[0];
  const farm = groupFarms(fields).find((f) => f.id === at?.farmId);
  const here = requests.filter((r) => r.farmId === farm?.id);
  const open = (id: string) => router.push({ pathname: "/inspect/[id]", params: { id } });
  return (
    <Columns
      first={
        <>
        <Table
          rows={requests}
          keyOf={(r) => r.id}
          nameOf={(r) => shown(r.parcelName)}
          selected={at?.id}
          onOpen={(r) => (chosen === r.id ? open(r.id) : setChosen(r.id))}
          columns={[
            {
              key: "parcel",
              title: t("table.parcel"),
              width: 1.8,
              sort: (r) => shown(r.parcelName),
              cell: (r) => (
                <View>
                  <AppText variant="bodyStrong">{r.parcelName}</AppText>
                  <AppText variant="caption">{[r.square ? t("inspect.squareN", { n: numbers.get(r.id) }) : t("inspect.wholeParcel"), r.farmName].join(" · ")}</AppText>
                </View>
              ),
            },
            { key: "asked", title: t("table.asked"), width: 0.7, sort: (r) => r.requestedAt, cell: (r) => shortDate(r.requestedAt.slice(0, 10), 0, i18n.language) },
            { key: "state", title: t("table.state"), width: 1.5, sort: (r) => t(`inspect.state.${r.status}`), cell: (r) => <StatusLabel status={r.status} /> },
          ]}
        />
        {at?.status === "rejected" ? <Banner written tone="danger" icon="redo" title={t("inspect.redoTitle")} body={at.lastReviewNote ? t("inspect.redoReason", { reason: at.lastReviewNote }) : undefined} /> : null}
        {at && isToDo(at) ? <OwnersToCall requestId={at.id} /> : null}
        </>
      }
      second={
        farm ? (
          <>
            <View style={{ height: 520, borderRadius: radius.card, overflow: "hidden" }}>
              <FarmMap
                farmId={farm.id}
                parcels={farm.parcels.map((p) => ({ id: p.id, name: p.name, boundary: p.boundary, status: "noData", outlineOnly: true, tappable: here.some((r) => r.parcelId === p.id) }))}
                marks={here.flatMap((r) => (r.square ? [{ key: r.id, corners: r.square, color: requestStyle[r.status].solid }] : []))}
                selected={at?.parcelId}
                onPressParcel={(id) => setChosen(requestForParcel(here, id)?.id)}
              />
            </View>
            {at ? <Button label={t("inspect.openRequest")} kind="secondary" onPress={() => open(at.id)} /> : null}
          </>
        ) : null
      }
    />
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
  const kept = useDrafts();
  const draftOf = (r: ReportRequest) => (isToDo(r) ? kept.find((d) => d.request === r.id) : undefined);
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
            labels={r.waits ? <WaitsTag /> : draftOf(r) ? <Tag tone="warning" icon="camera" text={t("inspect.draft", { n: draftOf(r)!.photos.length, all: r.photosNeeded })} /> : <StatusLabel status={r.status} />}
            onPress={() => router.push({ pathname: "/inspect/[id]", params: { id: r.id } })}
          />
        ))}
      </List>
    </View>
  );
}
