// The parcel of a waiting suggestion: its map with the squares to visit ringed, and its health now. It is
// the only crop health an admin sees, and it is gone once the suggestion is answered (ADR 0006).
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { CropLabel } from "@/components/CropIcon";
import { Banner, Tag } from "@/components/Label";
import { MapNote } from "@/components/MapParts";
import { Skeleton } from "@/components/Motion";
import { StateLegend } from "@/components/StateLegend";
import { StatusChip } from "@/components/StatusChip";
import { radius, space } from "@/constants/theme";
import { CAUSE_ICON } from "@/features/fields/advice";
import { FieldMap } from "@/features/fields/components/FieldMap";
import { PictureDate } from "@/features/fields/components/PictureDate";
import { useField } from "@/features/fields/hooks";
import { feddan } from "@/features/moderator/farms";
import { suggestionHealth, type Suggestion } from "@/features/moderator/suggestionsRepo";

// Never saved on the phone (savedCopy.ts).
const useHealth = (id: string) => useQuery({ queryKey: ["admin", "suggestionHealth", id], queryFn: () => suggestionHealth(id) });

export function SuggestionMap({ suggestion: s, height }: { suggestion: Suggestion; height: number }) {
  const { t } = useTranslation();
  const field = useField(s.parcelId).data;
  const health = useHealth(s.id);
  if (health.isPending || !field) return health.isError ? null : <Skeleton height={height} />;
  const squares = health.data?.squares ?? [];
  const asked = new Set(s.squares.map((q) => `${q.x}:${q.y}`));
  return (
    <View style={{ height, borderRadius: radius.card, overflow: "hidden" }}>
      <FieldMap
        field={field}
        squares={squares}
        selected={null}
        onSelect={() => {}}
        bottomInset={0}
        marks={squares.filter((q) => asked.has(q.key)).map((q) => ({ key: q.key, corners: q.corners, color: "none", ring: true }))}
      />
      <MapNote icon="todo" text={t("suggest.toVisit", { count: s.squares.length })} bottom={space.lg} />
    </View>
  );
}

export function SuggestionState({ suggestion: s }: { suggestion: Suggestion }) {
  const { t } = useTranslation();
  const field = useField(s.parcelId).data;
  const health = useHealth(s.id);
  if (health.isPending) return <Skeleton height={80} />;
  if (health.isError) return <Banner tone="warning" title={t("suggest.healthNeedsInternet")} />;
  const h = health.data;
  if (!h) return null;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
        <StatusChip status={h.status} />
        {h.cause ? <Tag tone={h.status === "critical" ? "danger" : "warning"} icon={CAUSE_ICON[h.cause]} text={t(`problem.${h.cause}`)} /> : null}
      </View>
      {field ? <CropLabel crop={field.crop} label={`${t(`crop.${field.crop}`)} · ${t("farms.feddan", { n: feddan(field.areaHa) })}`} /> : null}
      <PictureDate day={h.picture} />
      {h.clouds ? <AppText variant="caption">{t("owner.clouds")}</AppText> : null}
      <StateLegend />
      <AppText variant="secondary">{t("suggest.seeOnlyUntilAnswer")}</AppText>
    </View>
  );
}
