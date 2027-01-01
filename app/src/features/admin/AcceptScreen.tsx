// Admin: accept a moderator's suggestion. The parcel and its squares are filled in; the admin chooses the
// inspector and the number of photos.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button, ButtonRow } from "@/components/Button";
import { Columns } from "@/components/Columns";
import { Stepper } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { ChoiceMark, Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { shortDate } from "@/lib/dates";
import { useWide } from "@/lib/useWide";
import { errorCode } from "@/features/inspector/inspectionsRepo";
import { isToDo } from "@/features/inspector/requestStyle";
import { suggestionsRepo, useSuggestions, type Suggestion } from "@/features/moderator/suggestionsRepo";
import { shown } from "@/lib/names";
import { adminRepo } from "./adminRepo";
import { DeclineSheet } from "./DeclineSheet";
import { useAllRequests } from "./ReportsScreen";
import { SuggestionMap, SuggestionState } from "./SuggestionHealth";
import { useColors } from "@/lib/settings";

const USUAL_PHOTOS = 3;

export function AcceptScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const list = useSuggestions();
  const suggestion = list.data?.find((s) => s.id === id);
  if (list.isPending) return <LoadingScreen />;
  if (list.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void list.refetch()} />;
  if (!suggestion || suggestion.state !== "waiting") return <StateMessage icon="notFound" title={t("suggest.answered")} body={t("suggest.answeredBody")} />;
  return <Accept suggestion={suggestion} />;
}

function Accept({ suggestion: s }: { suggestion: Suggestion }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const queryClient = useQueryClient();
  const who = useQuery({ queryKey: ["admin", "canVisit", s.parcelId], queryFn: () => adminRepo.whoCanVisit(s.parcelId) });
  const requests = useAllRequests().data ?? [];
  const [inspector, setInspector] = useState<string | null>(null);
  const [photos, setPhotos] = useState(USUAL_PHOTOS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const chosen = inspector ?? (who.data?.length === 1 ? who.data[0].id : null);

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/reports"));
  const accept = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const made = await suggestionsRepo.accept(s, chosen, photos);
      showToast({ text: t("admin.requests.made", { count: made }) });
      leave();
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
      await queryClient.invalidateQueries({ queryKey: ["suggestions"] });
    } catch (e) {
      setError(errorCode(e) === "already_answered" ? t("suggest.answeredBody") : t("admin.person.failed"));
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("suggest.acceptTitle") }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: wide ? 1200 : 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <Columns
          shares={[3, 2]}
          first={<SuggestionMap suggestion={s} height={wide ? 620 : 300} />}
          second={
            <View style={{ gap: space.lg }}>
        <List>
          <ListRow title={s.parcelName} sub={`${s.farmName} · ${t("suggest.squares", { count: s.squares.length })}`} lead={<Lead icon="fields" />} />
        </List>
        <View style={{ gap: 2 }}>
          <AppText variant="secondary">{`${t("suggest.from", { name: s.madeBy })} · ${shortDate(s.madeAt.slice(0, 10), 0, i18n.language)}`}</AppText>
          <AppText variant="body" raw>
            {s.reason}
          </AppText>
        </View>
        <SuggestionState suggestion={s} />
        <AppText variant="section" accessibilityRole="header">
          {t("admin.requests.who")}
        </AppText>
        {who.isPending ? null : (who.data ?? []).length === 0 ? (
          <Banner tone="warning" title={t("suggest.nobody")} body={t("suggest.nobodyBody", { farm: shown(s.farmName) })} />
        ) : (
          <List>
            {(who.data ?? []).map((p) => (
              <ListRow
                key={p.id}
                role="radio"
                title={p.name}
                sub={t("suggest.openRequests", { count: requests.filter((r) => r.inspectorId === p.id && isToDo(r)).length })}
                lead={<ChoiceMark on={chosen === p.id} one />}
                selected={chosen === p.id}
                onPress={() => setInspector(p.id)}
              />
            ))}
          </List>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {t("suggest.photosEach")}
          </AppText>
          <Stepper value={photos} min={1} max={10} onChange={setPhotos} fewer={t("admin.requests.fewer")} more={t("admin.requests.more")} />
        </View>
        {error ? <Banner tone="danger" title={error} /> : null}
            </View>
          }
        />
      </FormScroll>
      <BottomBar>
        <ButtonRow>
          <Button label={t("suggest.decline")} kind="secondary" inline onPress={() => setDeclining(true)} disabled={busy} />
          <Button label={t("suggest.acceptAndAsk", { count: s.squares.length })} onPress={() => void accept()} disabled={busy || !chosen} />
        </ButtonRow>
      </BottomBar>
      <DeclineSheet suggestion={declining ? s : null} onClose={() => setDeclining(false)} onDeclined={leave} />
    </View>
  );
}
