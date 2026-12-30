// Admin: the inspectors' reports as a list, those that wait for a check first. Tap one to check it.
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Segments } from "@/components/Form";
import { Tag } from "@/components/Label";
import { List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { Thumbnail } from "@/components/Photo";
import { StateMessage } from "@/components/StateMessage";
import { useFields } from "@/features/fields/hooks";
import { useCrops } from "@/features/inspector/hooks";
import { StatusLabel } from "@/features/inspector/StatusLabel";
import { dayAndTime } from "@/lib/dates";
import { AdminPage } from "./AdminPage";
import { otherCrop, useReports } from "./reports";

type Filter = "waiting" | "approved" | "rejected" | "all";

export function ReportsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("waiting");
  const list = useReports();
  const crops = useCrops().data ?? [];
  const fields = useFields().data ?? [];
  const waits = (i: { review: string | null; requestId: string | null }) => !i.review && !!i.requestId;
  const listed = (list.data ?? []).filter((i) => (filter === "all" ? true : filter === "waiting" ? waits(i) : i.review === filter));

  return (
    <AdminPage
      over={t("tabs.reports")}
      title={list.isPending ? t("top.loading") : list.isError ? t("tabs.reports") : t("top.admin.reports", { count: list.data.filter(waits).length })}
      refreshing={list.isRefetching}
      onRefresh={() => void list.refetch()}
    >
      <Segments
        value={filter}
        onChange={setFilter}
        choices={(["waiting", "approved", "rejected", "all"] as const).map((f) => ({ value: f, label: t(`admin.photos.${f}`) }))}
      />
      {list.isPending ? (
        <Skeleton height={200} />
      ) : list.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />
      ) : listed.length === 0 ? (
        <StateMessage icon="report" title={t("admin.photos.emptyTitle")} body={t(`admin.photos.empty.${filter}`)} />
      ) : (
        <List>
          {listed.map((i) => (
            <ListRow
              key={i.id}
              title={i.parcelName}
              sub={[i.farmName, i.inspectorName, t("admin.requests.photos", { count: i.photoPaths.length }), t("admin.photos.made", { when: dayAndTime(i.photoDate, i18n.language) })].filter(Boolean).join(" · ")}
              lead={<Thumbnail path={i.photoPaths[0]} />}
              labels={
                <>
                  {filter === "waiting" || !i.requestId ? null : <StatusLabel status={i.review ?? "pending"} />}
                  {otherCrop(i, fields.find((f) => f.id === i.parcelId), crops) ? <Tag tone="danger" icon="different" text={t("admin.photos.different")} /> : null}
                </>
              }
              onPress={() => router.push({ pathname: "/admin/report/[id]", params: { id: i.id } })}
            />
          ))}
        </List>
      )}
    </AdminPage>
  );
}
