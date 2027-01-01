// Farm owner: one page about a parcel to share: a PDF on the phone, the print window in the browser.
import * as Print from "expo-print";
import { Stack } from "expo-router";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { AppText } from "@/components/AppText";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { FormScroll } from "@/components/FormScroll";
import { Banner, Tag } from "@/components/Label";
import { Card } from "@/components/List";
import { LoadingScreen } from "@/components/Motion";
import { ParcelPicture } from "@/components/ParcelPicture";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, printColours, stateOf } from "@/constants/labels";
import { space } from "@/constants/theme";
import { areaLabelValues } from "@/lib/geo";
import { shown } from "@/lib/names";
import { problemOf, todoSentence } from "./advice";
import { useField, useFieldSquares } from "./hooks";
import { onePage } from "./onePage";
import { useColors } from "@/lib/settings";

/** Prints a page of its own, not the app around it. */
function printInBrowser(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.append(frame);
}

export function ShareScreen({ id }: { id: string }) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const field = useField(id);
  const squares = useFieldSquares(id).data ?? [];
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (field.isPending) return <LoadingScreen />;
  if (field.isError) return <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void field.refetch()} />;
  const parcel = field.data;
  if (!parcel?.updatedAt) return <StateMessage icon="notFound" title="" body={t("field.notFound")} />;

  const long = (day: Date) => day.toLocaleDateString(i18n.language === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
  const picture = new Date(`${parcel.updatedAt}T12:00:00`);
  const cause = problemOf(parcel);
  const status = parcel.status.today;
  const facts = `${t(`crop.${parcel.crop}`)} · ${t("common.area", areaLabelValues(parcel.areaHa))}`;
  const from = t("share.picture", { date: long(picture) });
  const credit = t("account.copernicus", { year: String(picture.getFullYear()) });
  const html = () =>
    onePage({
      rtl: i18n.language === "ar",
      farm: shown(parcel.farmName),
      today: long(new Date()),
      parcel: shown(parcel.name),
      state: t(`state.${stateOf(status)}`),
      stateColours: printColours(status),
      reason: cause && needsAttention(status) ? t(`problem.${cause}`) : null,
      todo: todoSentence(t, parcel),
      facts: shown(facts),
      picture: shown(from),
      credit: shown(credit),
      squares,
    });
  const share = async () => {
    setBusy(true);
    setFailed(false);
    try {
      if (Platform.OS === "web") printInBrowser(html());
      else await Sharing.shareAsync((await Print.printToFileAsync({ html: html() })).uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: shown(parcel.name) });
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <Stack.Screen options={{ title: t("share.title") }} />
      <FormScroll contentContainerStyle={{ width: "100%", maxWidth: 560, alignSelf: "center", padding: space.lg, gap: space.lg }}>
        <Card>
          <AppText variant="caption">{`${shown(parcel.farmName)} · ${long(new Date())}`}</AppText>
          <AppText variant="title" accessibilityRole="header">
            {parcel.name}
          </AppText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <StatusChip status={status} />
            {cause && needsAttention(status) ? <Tag tone="warning" text={t(`problem.${cause}`)} /> : null}
          </View>
          <View style={{ alignItems: "center" }}>
            <ParcelPicture field={parcel} size={220} />
          </View>
          <AppText variant="body">{todoSentence(t, parcel)}</AppText>
          <AppText variant="secondary">{facts}</AppText>
          <AppText variant="caption">{`${from} ${credit}`}</AppText>
        </Card>
        <AppText variant="caption">{t("share.noCoordinates")}</AppText>
        {failed ? <Banner tone="danger" title={t("admin.person.failed")} /> : null}
      </FormScroll>
      <BottomBar>
        <Button label={t(Platform.OS === "web" ? "share.print" : "share.pdf")} icon="send" onPress={() => void share()} disabled={busy} />
      </BottomBar>
    </View>
  );
}
