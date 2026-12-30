// Moderator: the visits they suggested, and what the admin decided.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import type { IconName } from "@/components/Icon";
import { Tag } from "@/components/Label";
import { Card, Lead, type Tone } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { shortDate } from "@/lib/dates";
import { useSuggestions, type Suggestion } from "./suggestionsRepo";

const LOOK: Record<Suggestion["state"], { tone: Tone; icon: IconName }> = {
  waiting: { tone: "info", icon: "oldData" },
  accepted: { tone: "success", icon: "healthy" },
  declined: { tone: "plain", icon: "close" },
};

export function SuggestionsScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { data = [], isPending, isError, isRefetching, refetch } = useSuggestions();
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
      ) : (
        data.map((s) => (
          <Pressable key={s.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/field/[id]", params: { id: s.parcelId } })}>
            <Card>
              <View style={{ flexDirection: "row", gap: space.md }}>
                <Lead icon="fields" />
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText variant="bodyStrong">{s.parcelName}</AppText>
                  <Tag text={t(`suggest.state.${s.state}`)} {...LOOK[s.state]} />
                  <AppText variant="caption">{[s.farmName, t("suggest.squares", { count: s.squares.length }), shortDate(s.madeAt.slice(0, 10), 0, i18n.language)].join(" · ")}</AppText>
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
