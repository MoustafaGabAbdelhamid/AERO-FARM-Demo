// One farm on the moderator's home: its size, how much of it is in each state, and how old the picture is.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { CloudsTag } from "@/components/CloudsTag";
import { Icon } from "@/components/Icon";
import { Tag } from "@/components/Label";
import { STATUS, stateOf } from "@/constants/labels";
import { radius, space } from "@/constants/theme";
import { PictureDate } from "@/features/fields/components/PictureDate";
import { areaByColour, badParcels, feddan, newestPicture, type Farm } from "../farms";
import { useColors } from "@/lib/settings";

export function FarmCard({ farm }: { farm: Farm }) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  const bad = badParcels(farm.parcels, "today");
  const picture = newestPicture(farm.parcels);
  const worse = farm.parcels.filter((p) => p.worse).length; // a cloudy week changes no state, so it never counts
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/farm", params: { id: farm.id } })}
      accessibilityRole="button"
      style={({ pressed }) => ({
        gap: 10,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.pressed : colors.card,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <AppText variant="section">{farm.name}</AppText>
          <AppText variant="caption">
            {t("moderator.farmLine", { count: farm.parcels.length })} · {t("farms.feddan", { n: feddan(farm.areaHa) })}
          </AppText>
        </View>
        <Icon name="forward" size={20} color={colors.textSecondary} weight="bold" />
      </View>
      <StateBar farm={farm} />
      {picture ? (
        <>
          {bad.length > 0 ? (
            <Tag tone={bad.some((p) => p.status.today === "critical") ? "danger" : "warning"} icon="stressed" text={t("moderator.bad", { count: bad.length })} />
          ) : (
            <Tag tone="success" icon="healthy" text={t("moderator.allFine")} />
          )}
          {worse > 0 ? <Tag tone="danger" icon="less" text={t("moderator.gotWorse", { count: worse })} /> : null}
          <CloudsTag clouds={farm.parcels.some((p) => p.clouds)} />
          <PictureDate day={picture} />
        </>
      ) : (
        <Tag text={t("moderator.noPicture")} />
      )}
    </Pressable>
  );
}

/** The farm's area as one bar, split by colour. Its words say how much is in each state. */
function StateBar({ farm }: { farm: Farm }) {
  const { t } = useTranslation();
  const parts = areaByColour(farm.parcels, "today");
  const byState = new Map<string, number>();
  for (const p of parts) byState.set(stateOf(p.color), (byState.get(stateOf(p.color)) ?? 0) + p.areaHa);
  return (
    <View
      accessible
      accessibilityLabel={[...byState].map(([state, ha]) => t("farms.feddanOf", { n: feddan(ha), status: t(`state.${state}`) })).join(", ")}
      style={{ flexDirection: "row", gap: 2, height: 10 }}
    >
      {parts.map((p) => (
        <View key={p.color} style={{ flex: p.areaHa / farm.areaHa, borderRadius: 3, backgroundColor: STATUS[p.color].solid }} />
      ))}
    </View>
  );
}
