// Admin: everyone who can log in, by role. Tap a person to give them parcels, a new password, or switch
// them off. "Add a person" is its own page. The app never makes admins (there is one fixed admin).
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { Tag } from "@/components/Label";
import { Lead, List, ListRow } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import type { Role } from "@/features/auth/authStore";
import { AdminPage } from "./AdminPage";
import { adminRepo } from "./adminRepo";

const GROUPS: Role[] = ["farm_owner", "inspector", "moderator", "admin"];

export function PeopleScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people });

  return (
    <AdminPage
      over={t("tabs.people")}
      title={people.isPending ? t("top.loading") : people.isError ? t("tabs.people") : t("top.admin.people", { count: people.data.length })}
      refreshing={people.isRefetching}
      onRefresh={() => void people.refetch()}
    >
      <ButtonRow>
        <Button label={t("admin.people.add")} icon="addPerson" onPress={() => router.push("/admin/person/new")} />
      </ButtonRow>
      {people.isPending ? (
        <Skeleton height={260} />
      ) : people.isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void people.refetch()} />
      ) : (
        GROUPS.map((role) => {
          const group = people.data.filter((p) => p.role === role);
          if (group.length === 0) return null;
          return (
            <View key={role} style={{ gap: space.md }}>
              <AppText variant="section" accessibilityRole="header">
                {t(`admin.people.group.${role}`)}
              </AppText>
              <List>
                {group.map((p) => (
                  <ListRow
                    key={p.id}
                    title={p.fullName}
                    sub={p.username}
                    lead={<Lead icon="account" tone={p.isActive ? "info" : "plain"} />}
                    labels={p.isActive ? undefined : <Tag text={t("admin.person.off")} icon="off" />}
                    onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: p.id } })}
                  />
                ))}
              </List>
            </View>
          );
        })
      )}
    </AdminPage>
  );
}
