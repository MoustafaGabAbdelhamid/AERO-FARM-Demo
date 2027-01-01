// Admin: who changed what, the newest first, by person or by farm. Nobody can change this list.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { PickField } from "@/components/PickField";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { Table } from "@/components/Table";
import { clock, dayAndTime, dayName } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { useActivity, useChangeText, type Change } from "./activity";
import { adminRepo } from "./adminRepo";
import { useColors } from "@/lib/settings";

const ALL = "";

export function ActivityScreen() {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const [person, setPerson] = useState(ALL);
  const [farm, setFarm] = useState(ALL);
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people }).data ?? [];
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data ?? [];
  const list = useActivity({ person, farm });
  const wide = useWide();
  const text = useChangeText();
  const days = new Map<string, Change[]>();
  for (const c of list.data ?? []) {
    const day = dayName(c.at, i18n.language, t("activity.today"), t("activity.yesterday"));
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  const content = (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
        <View style={{ flexGrow: wide ? 0 : 1, flexBasis: wide ? undefined : 150, width: wide ? 260 : undefined }}>
          <PickField label={t("activity.person")} placeholder={t("activity.everyone")} value={person} onChange={setPerson} choices={[{ value: ALL, label: t("activity.everyone") }, ...people.map((p) => ({ value: p.id, label: p.fullName }))]} />
        </View>
        <View style={{ flexGrow: wide ? 0 : 1, flexBasis: wide ? undefined : 150, width: wide ? 260 : undefined }}>
          <PickField label={t("admin.person.farm")} placeholder={t("activity.allFarms")} value={farm} onChange={setFarm} choices={[{ value: ALL, label: t("activity.allFarms") }, ...farms.map((f) => ({ value: f.id, label: f.name }))]} />
        </View>
      </View>
      {list.isPending ? (
        <Skeleton height={260} />
      ) : list.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <StateMessage icon="history" title={t("activity.none")} body=" " />
      ) : (
        wide ? (
          <Table
            rows={list.data}
            keyOf={(c) => c.id}
            start={{ key: "when", down: true }}
            columns={[
              { key: "when", title: t("table.when"), width: 0.9, sort: (c) => c.at, cell: (c) => dayAndTime(c.at, i18n.language) },
              {
                key: "what",
                title: t("table.change"),
                width: 1.3,
                sort: (c) => text(c),
                cell: (c) => (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                    <Lead icon={c.icon} tone={c.tone} size={32} />
                    <AppText variant="bodyStrong" style={{ flex: 1 }}>
                      {text(c)}
                    </AppText>
                  </View>
                ),
              },
              { key: "who", title: t("table.who"), sort: (c) => shown(c.who ?? ""), cell: (c) => c.who ?? "" },
              { key: "about", title: t("table.where"), width: 1.4, cell: (c) => c.about.join(" · ") },
            ]}
          />
        ) : (
        [...days].map(([day, changes]) => (
          <View key={day} style={{ gap: space.md }}>
            <AppText variant="section" accessibilityRole="header">
              {day}
            </AppText>
            <List>
              {changes.map((c) => (
                <ListRow key={c.id} title={text(c)} sub={[c.who, ...c.about].filter(Boolean).join(" · ")} lead={<Lead icon={c.icon} tone={c.tone} />} end={<AppText variant="caption">{clock(c.at, i18n.language)}</AppText>} />
              ))}
            </List>
          </View>
        ))
        )
      )}
      {wide ? null : <AppText variant="caption">{t("activity.locked")}</AppText>}
    </>
  );
  if (wide)
    return (
      <RolePage title={t("activity.title")} sub={`${t("activity.newest")} ${t("activity.locked")}`} refreshing={list.isRefetching} onRefresh={() => void list.refetch()}>
        {content}
      </RolePage>
    );
  return (
    <ScrollView
      style={{ backgroundColor: colors.page }}
      contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
    >
      {content}
    </ScrollView>
  );
}
