// Moderator: suggest a visit: tap the squares, then say why. The admin reads it and decides.
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { TextField } from "@/components/Form";
import { FormScroll } from "@/components/FormScroll";
import { Banner } from "@/components/Label";
import { Lead, List, ListRow } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { showToast } from "@/components/Popup";
import { StateLegend } from "@/components/StateLegend";
import { StateMessage } from "@/components/StateMessage";
import { space } from "@/constants/theme";
import { SquarePicker } from "@/features/fields/components/SquarePicker";
import { useField } from "@/features/fields/hooks";
import type { FieldSquare } from "@/features/fields/types";
import { suggestionsRepo } from "./suggestionsRepo";
import { useColors } from "@/lib/settings";

const MOST = 50; // squares in one suggestion

export function SuggestScreen({ id }: { id: string }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const field = useField(id);
  const [picked, setPicked] = useState<FieldSquare[]>([]);
  const [step, setStep] = useState<"squares" | "why">("squares");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (field.isPending) return <LoadingScreen map />;
  if (field.isError) return <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void field.refetch()} />;
  if (!field.data) return <StateMessage icon="notFound" title="" body={t("field.notFound")} />;
  const parcel = field.data;

  const send = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await suggestionsRepo.make(id, parcel.name, picked.map(({ x, y }) => ({ x, y })), reason);
      await queryClient.invalidateQueries({ queryKey: ["suggestions"] });
      showToast({ text: t("suggest.sent") });
      if (router.canGoBack()) router.back();
      else router.replace("/suggestions");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("suggest.title") }} />
      {step === "squares" ? (
        <>
          <View style={{ flex: 1, minHeight: 240 }}>
            <SquarePicker parcel={parcel} picked={picked} onToggle={(sq) => setPicked((list) => (list.some((x) => x.key === sq.key) ? list.filter((x) => x.key !== sq.key) : list.length < MOST ? [...list, sq] : list))} />
          </View>
          <View style={{ gap: space.md, padding: space.lg }}>
            <View style={{ gap: 2 }}>
              <AppText variant="section">{t("suggest.tapSquares")}</AppText>
              <AppText variant="secondary" accessibilityLiveRegion="polite">
                {t("admin.requests.chosen", { count: picked.length })}
              </AppText>
            </View>
            <StateLegend />
          </View>
          <BottomBar>
            <Button label={t("suggest.nextWhy")} onPress={() => setStep("why")} disabled={picked.length === 0} />
          </BottomBar>
        </>
      ) : (
        <>
          <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg }}>
            <List>
              <ListRow title={parcel.name} sub={`${parcel.farmName} · ${t("suggest.squares", { count: picked.length })}`} lead={<Lead icon="fields" />} />
            </List>
            <TextField label={t("suggest.why")} hint={t("suggest.whyHint")} value={reason} onChangeText={setReason} maxLength={500} multiline />
            {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
          </FormScroll>
          <BottomBar>
            <Button label={t("common.goBack")} kind="secondary" onPress={() => setStep("squares")} />
            <Button label={t("suggest.send")} icon="send" onPress={() => void send()} disabled={busy || !reason.trim()} />
          </BottomBar>
        </>
      )}
    </View>
  );
}
