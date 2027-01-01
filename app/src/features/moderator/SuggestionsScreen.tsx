// Moderator: the visits they suggested, and what the admin decided.
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { ChoiceChips } from "@/components/Form";
import type { IconName } from "@/components/Icon";
import { Tag } from "@/components/Label";
import { Card, Lead, type Tone } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { Table } from "@/components/Table";
import { space } from "@/constants/theme";
import { shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { useSuggestions, type Suggestion } from "./suggestionsRepo";
import { useColors } from "@/lib/settings";

const LOOK: Record<Suggestion["state"], { tone: Tone; icon: IconName }> = {
  waiting: { tone: "info", icon: "oldData" },
  accepted: { tone: "success", icon: "healthy" },
  declined: { tone: "plain", icon: "close" },
};

export function SuggestionsScreen() {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { data = [], isPending, isError, isRefetching, refetch } = useSuggestions();
  const wide = useWide();
  const [filter, setFilter] = useState<Suggestion["state"] | "all">("all");
  const open = (s: Suggestion) => router.push({ pathname: "/field/[id]", params: { id: s.parcelId } });
  const day = (s: Suggestion) => shortDate(s.madeAt.slice(0, 10), 0, i18n.language);
  const count = (state: Suggestion["state"]) => data.filter((s) => s.state === state).length;
  return (
    <RolePage
      over={t("tabs.suggestions")}
      title={isPending ? t("top.loading") : isError ? t("tabs.suggestions") : t("top.moderator.suggestions", { count: data.filter((s) => s.state === "waiting").length })}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
    >
      {isPending ? (
        <Skeleton height={200} />
      ) : isError ? (
        <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />
      ) : data.length === 0 ? (
        <StateMessage icon="report" title={t("suggest.none")} body={t("suggest.noneBody")} />
      ) : wide ? (
        // A computer: one table that can be sorted and filtered. A row opens the parcel.
        <>
          <ChoiceChips
            value={filter}
            onChange={setFilter}
            choices={[{ value: "all" as const, label: t("moderator.showAll", { n: data.length }) }, ...(["waiting", "accepted", "declined"] as const).map((state) => ({ value: state, label: t(`suggest.filter.${state}`, { n: count(state) }) }))]}
          />
          <Table
            rows={data.filter((s) => filter === "all" || s.state === filter)}
            keyOf={(s) => s.id}
            nameOf={(s) => `${shown(s.parcelName)}${t("common.comma")}${day(s)}`}
            onOpen={open}
            start={{ key: "sent", down: true }}
            columns={[
              { key: "sent", title: t("table.sent"), width: 0.7, sort: (s) => s.madeAt, cell: day },
              {
                key: "parcel",
                title: t("table.parcel"),
                width: 1.2,
                sort: (s) => shown(s.parcelName),
                cell: (s) => (
                  <View>
                    <AppText variant="bodyStrong">{s.parcelName}</AppText>
                    <AppText variant="caption">{s.farmName}</AppText>
                  </View>
                ),
              },
              { key: "squares", title: t("table.squares"), width: 0.7, sort: (s) => s.squares.length, cell: (s) => s.squares.length },
              { key: "why", title: t("table.why"), width: 1.6, cell: (s) => <AppText variant="secondary" color={colors.text} raw>{s.reason}</AppText> },
              { key: "answer", title: t("table.answer"), width: 1.4, sort: (s) => t(`suggest.state.${s.state}`), cell: (s) => <View style={{ alignItems: "flex-start" }}><Tag text={t(`suggest.state.${s.state}`)} {...LOOK[s.state]} /></View> },
              { key: "reason", title: t("suggest.reason"), width: 1.4, cell: (s) => <AppText variant="secondary" color={colors.text} raw>{s.answer ?? ""}</AppText> },
            ]}
          />
        </>
      ) : (
        data.map((s) => (
          <Pressable key={s.id} accessibilityRole="button" onPress={() => open(s)}>
            <Card>
              <View style={{ flexDirection: "row", gap: space.md }}>
                <Lead icon="fields" />
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText variant="bodyStrong">{s.parcelName}</AppText>
                  <Tag text={t(`suggest.state.${s.state}`)} {...LOOK[s.state]} />
                  <AppText variant="caption">{[s.farmName, t("suggest.squares", { count: s.squares.length }), day(s)].join(" · ")}</AppText>
                </View>
              </View>
              <AppText variant="body" raw>
                {s.reason}
              </AppText>
              {s.answer ? (
                <View style={{ gap: 2 }}>
                  <AppText variant="caption">{t("suggest.reason")}</AppText>
                  <AppText variant="body" raw>
                    {s.answer}
                  </AppText>
                </View>
              ) : null}
            </Card>
          </Pressable>
        ))
      )}
    </RolePage>
  );
}
