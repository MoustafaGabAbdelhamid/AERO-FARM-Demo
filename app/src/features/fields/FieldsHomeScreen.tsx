// Farm owner home. First how many parcels need them, then each parcel with the worst first and what
// to do, and then the parcels on the map.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button, ButtonRow } from "@/components/Button";
import { CloudsTag } from "@/components/CloudsTag";
import { Icon } from "@/components/Icon";
import { Columns } from "@/components/Columns";
import { Banner } from "@/components/Label";
import { Card } from "@/components/List";
import { Appear, Skeleton } from "@/components/Motion";
import { MOST_WITH_SQUARES, ParcelPicture } from "@/components/ParcelPicture";
import { RolePage } from "@/components/RolePage";
import { StateMessage } from "@/components/StateMessage";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, stateOf, STATUS } from "@/constants/labels";
import { radius, space } from "@/constants/theme";
import { FarmMap } from "@/features/moderator/components/FarmMap";
import { useAuth } from "@/features/auth/authStore";
import { groupFarms, newestPicture, type Farm } from "@/features/moderator/farms";
import { daysSince, isStale, shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useWide } from "@/lib/useWide";
import { CAUSE_ICON, problemOf, todoSentence } from "./advice";
import { OwnerWide } from "./OwnerWide";
import { LookFirst } from "./components/LookFirst";
import { PictureDate } from "./components/PictureDate";
import { useFields } from "./hooks";
import { useNews } from "./useNews";
import { ownerSentence } from "./topSentence";
import type { Field } from "./types";
import { useColors, useLooks } from "@/lib/settings";

export function FieldsHomeScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const wide = useWide();
  const { data, isPending, isError, refetch, isRefetching } = useFields(); // the worst first
  const parcels = data ?? [];
  const news = useNews(useAuth().profile?.id, data);
  const newest = newestPicture(parcels);
  const comma = i18n.language === "ar" ? "، " : ", ";
  const farms = groupFarms(parcels);
  const open = (id: string, focus?: "problem") => router.push({ pathname: "/field/[id]", params: focus ? { id, focus } : { id } });

  return (
    <RolePage
      title={isPending ? t("top.loading") : isError ? t("tabs.myFarm") : ownerSentence(t, parcels)}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      // A computer has no date on each parcel's card, so the top line says which picture this is.
      sub={
        !newest
          ? undefined
          : parcels.every((p) => stateOf(p.status.today) === "healthy")
            ? t("owner.weLookAgain", { date: shortDate(newest, 0, i18n.language) })
            : wide
              ? [farms.length === 1 ? shown(farms[0].name) : null, t("owner.pictureOf", { count: daysSince(newest), date: shortDate(newest, 0, i18n.language) })].filter(Boolean).join(" · ")
              : undefined
      }
    >
      {news.got.length + news.lost.length > 0 ? (
        <Banner tone="info" title={[news.got.length > 0 ? t("owner.got", { names: news.got.map(shown).join(comma) }) : "", news.lost.length > 0 ? t("owner.lost", { names: news.lost.map(shown).join(comma) }) : ""].filter(Boolean).join(" ")}>
          <Button label={t("common.ok")} kind="secondary" small inline onPress={news.dismiss} />
        </Banner>
      ) : null}
      {isPending ? (
        <>
          <Skeleton height={190} />
          <Skeleton height={110} />
        </>
      ) : isError ? (
        <StateMessage icon="offline" title={t("home.errorTitle")} body={t("home.errorBody")} actionLabel={t("common.retry")} onAction={() => void refetch()} />
      ) : parcels.length === 0 ? (
        <StateMessage icon="fields" title={t("home.emptyTitle")} body={t("home.emptyBody")} />
      ) : wide ? (
        <OwnerWide parcels={parcels} farms={farms} />
      ) : (
        <Columns
          first={
            <View style={{ gap: space.md }}>
              {parcels.map((p, i) => (
                <Appear key={p.id} index={i}>
                  <ParcelCard parcel={p} farmName={farms.length > 1 ? p.farmName : undefined} withSquares={parcels.length <= MOST_WITH_SQUARES} onOpen={(focus) => open(p.id, focus)} />
                </Appear>
              ))}
            </View>
          }
          second={
            <>
              <AppText variant="section" accessibilityRole="header">
                {t("owner.onMap")}
              </AppText>
              {farms.map((farm) => (
                <FarmOnMap key={farm.id} farm={farm} named={farms.length > 1} onOpen={open} />
              ))}
            </>
          }
        />
      )}
    </RolePage>
  );
}

/** A parcel: its picture, name, state and date. One that needs the owner also says what to do. */
function ParcelCard({ parcel, farmName, withSquares, onOpen }: { parcel: Field; farmName?: string; withSquares: boolean; onOpen: (focus?: "problem") => void }) {
  const { STATUS: chips } = useLooks();
  const colors = useColors();
  const { t } = useTranslation();
  const status = parcel.status.today;
  const cause = problemOf(parcel);
  const needsMe = needsAttention(status);
  return (
    <Card>
      <Pressable onPress={() => onOpen()} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, opacity: pressed ? 0.7 : 1 })}>
        <ParcelPicture field={parcel} size={84} withSquares={withSquares} />
        <View style={{ flex: 1, gap: 5 }}>
          <AppText variant="section">{parcel.name}</AppText>
          {farmName ? <AppText variant="caption">{farmName}</AppText> : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <StatusChip status={status} size="sm" />
            <CloudsTag clouds={parcel.clouds} />
          </View>
          <PictureDate day={parcel.updatedAt} />
        </View>
        {needsMe ? null : <Icon name="forward" size={20} color={colors.textSecondary} />}
      </Pressable>
      {needsMe ? (
        <>
          <View style={{ height: 1, backgroundColor: colors.border }} />
          {isStale(parcel.updatedAt) ? <LookFirst updatedAt={parcel.updatedAt} /> : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Icon name={cause ? CAUSE_ICON[cause] : STATUS[status].icon} size={24} color={chips[status].text} />
            <AppText variant="body" style={{ flex: 1 }}>
              {todoSentence(t, parcel)}
            </AppText>
          </View>
          <ButtonRow>
            <Button label={t("owner.showWhere")} icon="showWhere" onPress={() => onOpen("problem")} />
          </ButtonRow>
        </>
      ) : null}
    </Card>
  );
}

function FarmOnMap({ farm, named, onOpen }: { farm: Farm; named: boolean; onOpen: (id: string) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      {named ? <AppText variant="bodyStrong">{farm.name}</AppText> : null}
      <View style={{ height: 280, borderRadius: radius.card, overflow: "hidden" }}>
        <FarmMap farmId={farm.id} parcels={farm.parcels.map((p) => ({ id: p.id, name: p.name, boundary: p.boundary, status: p.status.today }))} onPressParcel={onOpen} />
      </View>
    </View>
  );
}
