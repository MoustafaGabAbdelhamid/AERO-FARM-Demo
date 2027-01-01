// Admin: what waits for a check, every request with its state, and what moderators suggest.
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { ChoiceChips, Segments } from "@/components/Form";
import { Tag } from "@/components/Label";
import { Card, Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { Thumbnail } from "@/components/Photo";
import { StateMessage } from "@/components/StateMessage";
import { Table } from "@/components/Table";
import { fonts, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { useCrops } from "@/features/inspector/hooks";
import { inspectionsRepo, REQUEST_STATUSES, type RequestStatus } from "@/features/inspector/inspectionsRepo";
import { StatusLabel } from "@/features/inspector/StatusLabel";
import { useSuggestions, type Suggestion } from "@/features/moderator/suggestionsRepo";
import { dayAndTime, shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { AdminPage } from "./AdminPage";
import { DeclineSheet } from "./DeclineSheet";
import { ReportMarks } from "./ReportMarks";
import { marksOf, otherCrop, useReports, waitsForAdmin } from "./reports";

const PARTS = ["check", "requests", "suggestions"] as const;
type Part = (typeof PARTS)[number];
export const useAllRequests = () => useQuery({ queryKey: ["requests", "all"], queryFn: () => inspectionsRepo.requests() });

export function ReportsScreen() {
  const { t } = useTranslation();
  const wide = useWide();
  const router = useRouter();
  const { part: asked } = useLocalSearchParams<{ part?: string }>();
  const part: Part = PARTS.find((p) => p === asked) ?? "check";
  const reports = useReports();
  const requests = useAllRequests();
  const suggestions = useSuggestions();
  const list = part === "check" ? reports : part === "requests" ? requests : suggestions;
  const waiting = reports.data?.filter(waitsForAdmin).length ?? 0;
  const open = suggestions.data?.filter((s) => s.state === "waiting").length ?? 0;

  return (
    <AdminPage
      over={t("tabs.reports")}
      title={
        list.isPending
          ? t("top.loading")
          : list.isError
            ? t("tabs.reports")
            : part === "check"
              ? t("top.admin.reports", { count: waiting })
              : part === "requests"
                ? t("top.admin.requests", { count: requests.data?.length ?? 0 })
                : t("top.admin.suggestions", { count: open })
      }
      refreshing={list.isRefetching}
      onRefresh={() => void list.refetch()}
    >
      {wide ? null : <Segments value={part} onChange={(p) => router.setParams({ part: p })} choices={PARTS.map((p) => ({ value: p, label: t(`admin.reports.${p}`) }))} />}
      {list.isPending ? (
        <Skeleton height={200} />
      ) : list.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />
      ) : part === "check" ? (
        <ToCheck />
      ) : part === "requests" ? (
        <Requests />
      ) : (
        <Suggestions list={(suggestions.data ?? []).filter((s) => s.state === "waiting")} />
      )}
    </AdminPage>
  );
}

function ToCheck() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const reports = (useReports().data ?? []).filter(waitsForAdmin);
  const crops = useCrops().data ?? [];
  const fields = useFields().data ?? [];
  if (reports.length === 0) return <StateMessage icon="report" title={t("admin.photos.emptyTitle")} body={t("admin.photos.empty")} />;
  const marked = (i: (typeof reports)[number]) => {
    const different = otherCrop(i, fields.find((f) => f.id === i.parcelId), crops);
    return different || marksOf(i).length > 0 ? (
      <>
        {different ? <Tag tone="danger" icon="different" text={t("admin.photos.different")} /> : null}
        <ReportMarks report={i} />
      </>
    ) : null;
  };
  const open = (id: string) => router.push({ pathname: "/admin/report/[id]", params: { id } });
  if (wide)
    return (
      <Table
        rows={reports}
        keyOf={(i) => i.id}
        nameOf={(i) => shown(i.parcelName)}
        onOpen={(i) => open(i.id)}
        columns={[
          {
            key: "parcel",
            title: t("table.parcel"),
            width: 1.6,
            sort: (i) => shown(i.parcelName),
            cell: (i) => (
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <Thumbnail path={i.photoPaths[0]} />
                <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
                  {i.parcelName}
                </AppText>
              </View>
            ),
          },
          { key: "farm", title: t("table.farm"), width: 1.2, sort: (i) => shown(i.farmName), cell: (i) => i.farmName },
          { key: "inspector", title: t("table.inspector"), width: 1, sort: (i) => shown(i.inspectorName ?? ""), cell: (i) => i.inspectorName ?? "" },
          { key: "made", title: t("table.made"), width: 1, sort: (i) => i.photoDate, cell: (i) => dayAndTime(i.photoDate, i18n.language) },
          { key: "marks", title: t("table.notice"), width: 1.4, cell: (i) => <View style={{ alignItems: "flex-start", gap: 4 }}>{marked(i)}</View> },
        ]}
      />
    );
  return (
    <List>
      {reports.map((i) => (
        <ListRow
          key={i.id}
          title={i.parcelName}
          sub={[i.farmName, i.inspectorName, t("admin.requests.photos", { count: i.photoPaths.length }), t("admin.photos.made", { when: dayAndTime(i.photoDate, i18n.language) })].filter(Boolean).join(" · ")}
          lead={<Thumbnail path={i.photoPaths[0]} />}
          labels={marked(i)}
          onPress={() => open(i.id)}
        />
      ))}
    </List>
  );
}

function Requests() {
  const wide = useWide();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<RequestStatus | "all">("all");
  const requests = useAllRequests().data ?? [];
  const oldReports = (useReports().data ?? []).filter((r) => !r.requestId); // from before reports were asked for
  if (requests.length === 0) return <StateMessage icon="report" title={t("admin.requests.none")} body={t("admin.requests.noneBody")} />;
  const listed = requests.filter((r) => state === "all" || r.status === state).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const count = (s: RequestStatus) => requests.filter((r) => r.status === s).length;
  return (
    <>
      <ChoiceChips
        value={state}
        onChange={setState}
        choices={[{ value: "all" as const, label: `${t("admin.photos.all")} ${requests.length}` }, ...REQUEST_STATUSES.filter((s) => count(s) > 0 || s === state).map((s) => ({ value: s, label: `${t(`admin.requests.state.${s}`)} ${count(s)}` }))]}
      />
      {wide ? (
        <Table
          rows={listed}
          keyOf={(r) => r.id}
          nameOf={(r) => shown(r.parcelName)}
          onOpen={(r) => router.push({ pathname: "/admin/request/[id]", params: { id: r.id } })}
          start={{ key: "asked", down: true }}
          columns={[
            { key: "parcel", title: t("table.parcel"), width: 1.3, sort: (r) => shown(r.parcelName), cell: (r) => <AppText variant="bodyStrong">{r.parcelName}</AppText> },
            { key: "farm", title: t("table.farm"), width: 1.3, sort: (r) => shown(r.farmName), cell: (r) => r.farmName },
            { key: "inspector", title: t("table.inspector"), width: 1.2, sort: (r) => shown(r.inspectorName ?? ""), cell: (r) => r.inspectorName ?? "" },
            { key: "photos", title: t("admin.requests.photosNeeded"), width: 0.6, sort: (r) => r.photosNeeded, cell: (r) => r.photosNeeded },
            { key: "asked", title: t("table.asked"), width: 0.8, sort: (r) => r.requestedAt, cell: (r) => shortDate(r.requestedAt.slice(0, 10), 0, i18n.language) },
            { key: "state", title: t("table.state"), width: 1.1, sort: (r) => t(`admin.requests.state.${r.status}`), cell: (r) => <StatusLabel status={r.status} forAdmin /> },
          ]}
        />
      ) : (
      <List>
        {listed.map((r) => (
          <ListRow
            key={r.id}
            title={r.parcelName}
            sub={[r.inspectorName, r.farmName, t("inspect.askedOn", { date: shortDate(r.requestedAt.slice(0, 10), 0, i18n.language) })].filter(Boolean).join(" · ")}
            labels={<StatusLabel status={r.status} forAdmin />}
            onPress={() => router.push({ pathname: "/admin/request/[id]", params: { id: r.id } })}
          />
        ))}
      </List>
      )}
      {state === "all" && oldReports.length > 0 ? (
        <View style={{ gap: space.md }}>
          <AppText variant="section" accessibilityRole="header">
            {t("admin.requests.older")}
          </AppText>
          <List>
            {oldReports.map((r) => (
              <ListRow
                key={r.id}
                title={r.parcelName}
                sub={[r.inspectorName, r.farmName, t("admin.photos.made", { when: dayAndTime(r.photoDate, i18n.language) })].filter(Boolean).join(" · ")}
                lead={<Thumbnail path={r.photoPaths[0]} />}
                onPress={() => router.push({ pathname: "/admin/report/[id]", params: { id: r.id } })}
              />
            ))}
          </List>
        </View>
      ) : null}
    </>
  );
}

function Suggestions({ list }: { list: Suggestion[] }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [declining, setDeclining] = useState<Suggestion | null>(null);
  if (list.length === 0) return <StateMessage icon="report" title={t("suggest.noneWaiting")} body={t("suggest.noneWaitingBody")} />;
  return (
    <>
      {list.map((s) => (
        <Card key={s.id}>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <Lead icon="fields" />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{s.parcelName}</AppText>
              <AppText variant="caption">{[s.madeBy, s.farmName, t("suggest.squares", { count: s.squares.length }), shortDate(s.madeAt.slice(0, 10), 0, i18n.language)].join(" · ")}</AppText>
            </View>
          </View>
          <AppText variant="body" raw style={{ fontFamily: fonts.regular }}>
            {s.reason}
          </AppText>
          <ButtonRow>
            <Button label={t("suggest.decline")} kind="secondary" onPress={() => setDeclining(s)} />
            <Button label={t("suggest.accept")} onPress={() => router.push({ pathname: "/admin/accept/[id]", params: { id: s.id } })} />
          </ButtonRow>
        </Card>
      ))}
      <DeclineSheet key={declining?.id ?? ""} suggestion={declining} onClose={() => setDeclining(null)} />
    </>
  );
}
