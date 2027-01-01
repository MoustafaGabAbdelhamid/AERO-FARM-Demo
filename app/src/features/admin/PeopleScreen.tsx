// Admin: everyone who can log in. Tap a person to give them parcels, a new password, or switch them off.
// Who never logged in, or can see nothing yet, is marked: they may need help. On a phone people are listed by
// role, on a computer in one table. The app never makes admins.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { ChoiceChips } from "@/components/Form";
import { Tag } from "@/components/Label";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { Table } from "@/components/Table";
import { space } from "@/constants/theme";
import type { Role } from "@/features/auth/authStore";
import { shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { AdminPage } from "./AdminPage";
import { adminRepo, type Person, managedPeople } from "./adminRepo";
import { rolesLine } from "./attention";

const GROUPS: Role[] = ["farm_owner", "inspector", "moderator", "admin"];
const NEEDS = ["never", "nothing", "off"] as const;
const COUNTED = ["farm_owner", "inspector", "moderator"] as const;
type Need = (typeof NEEDS)[number];

export function PeopleScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });
  const access = useQuery({ queryKey: ["admin", "assignments", "all"], queryFn: adminRepo.allAccess }).data;
  const [filter, setFilter] = useState<Need | (typeof COUNTED)[number] | "all">("all");

  const needs = (p: Person): Need[] =>
    !p.isActive ? ["off"] : p.role === "admin" ? [] : [...(p.lastLogin ? [] : ["never" as const]), ...(access && !access.has(p.id) ? ["nothing" as const] : [])];
  const everyone = people.data ?? [];
  const managed = managedPeople(everyone);
  // A computer has one table, so the roles are among the filters; a phone already lists people by role.
  const roles = wide ? COUNTED.filter((role) => managed.some((p) => p.role === role)) : [];
  const ofRole = (role: Role) => managed.filter((p) => p.role === role);
  const byRole = COUNTED.find((role) => role === filter);
  const listed = byRole ? ofRole(byRole) : everyone.filter((p) => filter === "all" || needs(p).includes(filter as Need));
  const count = (n: Need) => everyone.filter((p) => needs(p).includes(n)).length;
  const open = (p: Person) => router.push({ pathname: "/admin/person/[id]", params: { id: p.id } });
  const marks = (p: Person) => {
    const list = needs(p);
    return list.length === 0 ? undefined : (
      <>
        {list.map((n) => (
          <Tag key={n} text={t(`admin.people.need.${n}`)} tone={n === "off" ? "plain" : "warning"} icon={n === "off" ? "off" : n === "never" ? "key" : "fields"} />
        ))}
      </>
    );
  };
  const sees = (p: Person) => {
    const a = access?.get(p.id);
    return p.role === "admin" ? t("activity.allFarms") : !a ? "–" : [a.farms > 0 ? t("top.admin.farms", { count: a.farms }) : null, a.parcels > 0 ? t("admin.farms.parcels", { count: a.parcels }) : null].filter(Boolean).join(" · ");
  };

  return (
    <AdminPage
      over={t("tabs.people")}
      title={people.isPending ? t("top.loading") : people.isError ? t("tabs.people") : t("top.admin.people", { count: managed.length })}
      sub={wide && people.data ? `${rolesLine(t, managed)}. ${t("admin.people.notCounted")}` : undefined}
      refreshing={people.isRefetching}
      onRefresh={() => void people.refetch()}
      wideActions={<Button label={t("admin.people.add")} icon="addPerson" small inline onPress={() => router.push("/admin/person/new")} />}
    >
      {wide ? null : (
        <ButtonRow>
          <Button label={t("admin.people.add")} icon="addPerson" onPress={() => router.push("/admin/person/new")} />
        </ButtonRow>
      )}
      {people.isPending ? (
        <Skeleton height={260} />
      ) : people.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void people.refetch()} />
      ) : (
        <>
          {!wide && count("off") > 0 ? <AppText variant="secondary">{t("admin.people.offApart", { count: count("off") })}</AppText> : null}
          {roles.length > 0 || NEEDS.some((n) => count(n) > 0) ? (
            <ChoiceChips
              value={filter}
              onChange={setFilter}
              choices={[{ value: "all" as const, label: t("admin.photos.all") }, ...roles.map((role) => ({ value: role, label: `${t(`admin.people.group.${role}`)} ${ofRole(role).length}` })), ...NEEDS.filter((n) => count(n) > 0 || n === filter).map((n) => ({ value: n, label: `${t(`admin.people.need.${n}`)} ${count(n)}` }))]}
            />
          ) : null}
          {wide ? (
            <Table
              rows={listed}
              keyOf={(p) => p.id}
              nameOf={(p) => shown(p.fullName)}
              onOpen={open}
              start={{ key: "name" }}
              columns={[
                { key: "name", title: t("table.person"), width: 1.4, sort: (p) => shown(p.fullName), cell: (p) => <AppText variant="bodyStrong">{p.fullName}</AppText> },
                { key: "role", title: t("admin.people.role"), sort: (p) => t(`account.role.${p.role}`), cell: (p) => t(`account.role.${p.role}`) },
                { key: "username", title: t("admin.people.username"), sort: (p) => p.username, cell: (p) => <AppText variant="secondary" raw>{p.username}</AppText> },
                { key: "sees", title: t("table.sees"), width: 1.2, cell: sees },
                { key: "login", title: t("table.lastLogin"), width: 0.9, sort: (p) => p.lastLogin ?? "", cell: (p) => (p.lastLogin ? shortDate(p.lastLogin.slice(0, 10), 0, i18n.language) : "–") },
                { key: "needs", title: t("table.needs"), width: 1.3, sort: (p) => -needs(p).length, cell: (p) => <View style={{ gap: 4 }}>{marks(p)}</View> },
              ]}
            />
          ) : (
            GROUPS.map((role) => {
              const group = listed.filter((p) => p.role === role);
              if (group.length === 0) return null;
              return (
                <View key={role} style={{ gap: space.md }}>
                  <AppText variant="section" accessibilityRole="header">
                    {t(`admin.people.group.${role}`)}
                  </AppText>
                  <List>
                    {group.map((p) => (
                      <ListRow key={p.id} title={p.fullName} sub={p.username} lead={<Lead icon="account" tone={p.isActive ? "info" : "plain"} />} labels={marks(p)} onPress={() => open(p)} />
                    ))}
                  </List>
                </View>
              );
            })
          )}
        </>
      )}
    </AdminPage>
  );
}
