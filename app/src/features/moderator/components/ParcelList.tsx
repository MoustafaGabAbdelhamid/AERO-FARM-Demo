// The farm's parcels as a list under the map, by name. Tap a card to open the parcel.
//   Farm owner: each card shows the parcel's condition today, its problem and what to do, and a red
//           dot when it has a new alert (from the Alerts tab).
//   Moderator: each card shows the condition in the chosen week with its score and main reason, and
//           the farm owner(s) on the parcel.
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Appear } from "@/components/Motion";
import { CropLabel } from "@/components/CropIcon";
import { Icon } from "@/components/Icon";
import { MOST_WITH_SQUARES, ParcelPicture } from "@/components/ParcelPicture";
import { StatusChip } from "@/components/StatusChip";
import { needsAttention, STATUS, stateOf } from "@/constants/labels";
import { colors, radius, space } from "@/constants/theme";
import { useAlertRows } from "@/features/alerts/alertsStore";
import { CAUSE_ICON, todoSentence } from "@/features/fields/advice";
import type { Field, Period } from "@/features/fields/types";
import { supabase } from "@/lib/supabase";

const byName = (a: Field, b: Field) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Farm owner names per parcel of a farm (moderators and admins only; see parcel_owners). */
function useParcelOwners(farmId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["parcelOwners", farmId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("parcel_owners", { p_farm: farmId });
      if (error) throw error;
      const names = new Map<string, string[]>();
      for (const r of (data ?? []) as { parcel_id: string; owner_name: string }[]) {
        names.set(r.parcel_id, [...(names.get(r.parcel_id) ?? []), r.owner_name]);
      }
      return names;
    },
  });
}

type Props = {
  farmId: string;
  parcels: Field[];
  role: "farm_owner" | "moderator";
  period: Period;
  onOpen: (id: string, focus?: "problem") => void;
};

export function ParcelList({ farmId, parcels, role, period, onOpen }: Props) {
  const { t } = useTranslation();
  const isOwner = role === "farm_owner";
  const owners = useParcelOwners(farmId, !isOwner);
  const alerts = useAlertRows(); // farm owners only (off for others)
  const unread = new Set((alerts.data ?? []).filter((a) => !a.read_at).map((a) => a.parcel_id));

  return (
    <View style={{ gap: space.sm, marginTop: space.sm }}>
      <AppText variant="section" accessibilityRole="header">
        {t("farms.parcelsList")} ({parcels.length})
      </AppText>
      {[...parcels].sort(byName).map((f, i) => (
        <Appear key={f.id} index={i}>
          <ParcelCard
            field={f}
            period={isOwner ? "today" : period}
            isOwner={isOwner}
            hasAlert={isOwner && unread.has(f.id)}
            ownerNames={isOwner ? undefined : (owners.data?.get(f.id) ?? (owners.data ? [] : undefined))}
            withSquares={parcels.length <= MOST_WITH_SQUARES}
            onOpen={() => onOpen(f.id)}
          />
        </Appear>
      ))}
    </View>
  );
}

function ParcelCard({
  field,
  period,
  isOwner,
  hasAlert,
  ownerNames,
  withSquares,
  onOpen,
}: {
  field: Field;
  period: Period;
  isOwner: boolean;
  hasAlert: boolean;
  ownerNames?: string[]; // undefined = still loading
  withSquares: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const status = field.status[period];
  const s = STATUS[status];
  const showProblem = needsAttention(status);
  const cause = showProblem ? field.problems[period] : undefined;
  const score = !isOwner && period === "today" ? field.health?.score : undefined; // numbers: moderators only

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${field.name}, ${t(`state.${stateOf(status)}`)}${hasAlert ? `, ${t("farms.newAlert")}` : ""}`}
      style={({ pressed }) => ({
        gap: space.sm,
        padding: space.md,
        borderRadius: radius.card,
        borderWidth: hasAlert ? 2 : 1,
        borderColor: hasAlert ? STATUS.critical.border : colors.border,
        backgroundColor: pressed ? colors.pressed : colors.card,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <ParcelPicture field={field} period={period} withSquares={withSquares} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {field.name}
            </AppText>
            {hasAlert ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: STATUS.critical.solid }} />
                <AppText variant="caption" color={STATUS.critical.text}>
                  {t("farms.newAlert")}
                </AppText>
              </View>
            ) : null}
          </View>
          <CropLabel crop={field.crop} label={t(`crop.${field.crop}`)} />
          {isOwner ? null : (
            <AppText variant="caption" numberOfLines={2}>
              {ownerNames === undefined
                ? " "
                : ownerNames.length > 0
                  ? t("farms.owners", { names: ownerNames.join(" · ") })
                  : t("farms.noOwner")}
            </AppText>
          )}
        </View>
        <Icon name="forward" size={18} color={colors.textSecondary} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <StatusChip status={status} size="sm" />
        {score != null ? <AppText variant="bodyStrong">{`${Math.round(score)}%`}</AppText> : null}
      </View>
      {showProblem ? (
        <View style={{ gap: 2 }}>
          {cause ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
              <Icon name={CAUSE_ICON[cause]} size={20} color={s.text} />
              <AppText variant="bodyStrong" color={s.text} style={{ flexShrink: 1 }}>
                {t(`problem.${cause}`)}
              </AppText>
            </View>
          ) : null}
          {isOwner ? <AppText variant="secondary">{todoSentence(t, field)}</AppText> : null}
        </View>
      ) : null}
    </Pressable>
  );
}
