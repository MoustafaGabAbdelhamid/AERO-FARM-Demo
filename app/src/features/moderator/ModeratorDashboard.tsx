// The moderator's dashboard on a computer: four numbers, the farms on a map, the last ten weeks, and
// every parcel in a table, the worst first.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useWindowDimensions, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { CropLabel } from "@/components/CropIcon";
import { FarmsMap } from "@/components/FarmsMap";
import { ChoiceChips } from "@/components/Form";
import { Icon, type IconName } from "@/components/Icon";
import { Lead, type Tone } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { MOST_WITH_SQUARES, ParcelPicture } from "@/components/ParcelPicture";
import { PickField } from "@/components/PickField";
import { RolePage } from "@/components/RolePage";
import { StatusChip } from "@/components/StatusChip";
import { Table } from "@/components/Table";
import { needsAttention, SEVERITY, stateOf } from "@/constants/labels";
import { fonts, radius, space } from "@/constants/theme";
import { fieldsRepo } from "@/features/fields/fieldsRepo";
import type { Field } from "@/features/fields/types";
import { longDate, shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useColors, useLooks } from "@/lib/settings";
import { TrialNote } from "./components/TrialNote";
import { ExportButton } from "./ExportButton";
import { badParcels, feddan, newestPicture, type Farm } from "./farms";
import { WeeksChart, type Week } from "./WeeksChart";

const SHOWN = 8; // rows of the table before "Show all"

export function ModeratorDashboard({ fields, farms }: { fields: Field[]; farms: Farm[] }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const colors = useColors();
  const roomy = useWindowDimensions().width >= 1280; // on a narrower window the farm goes under the parcel, and the area goes
  const trend = useQuery({ queryKey: ["trend"], queryFn: fieldsRepo.trend }).data;
  const [part, setPart] = useState<"all" | "bad" | "worse">("all");
  const [farmId, setFarmId] = useState("all");
  const [every, setEvery] = useState(false);

  const bad = badParcels(fields, "today");
  const worse = fields.filter((f) => f.worse);
  const next = badParcels(fields, "nextWeek").length;
  const unclear = fields.filter((f) => f.clouds || !f.updatedAt);
  const newest = newestPicture(fields);
  const before = new Map(trend?.before.map((b) => [b.parcel, b]));
  const open = (id: string) => router.push({ pathname: "/field/[id]", params: { id } });

  const listed = fields
    .filter((f) => (farmId === "all" || f.farmId === farmId) && (part === "all" || (part === "bad" ? needsAttention(f.status.today) : f.worse)))
    .sort((a, b) => SEVERITY[b.status.today] - SEVERITY[a.status.today] || (a.health?.score ?? 101) - (b.health?.score ?? 101) || a.name.localeCompare(b.name));

  const worseSub =
    worse.length === 0
      ? t("moderator.dash.noneWorse")
      : worse.length === 1
        ? [shown(worse[0].name), before.get(worse[0].id) ? t("moderator.dash.since", { date: longDate(before.get(worse[0].id)!.picture, i18n.language) }) : null].filter(Boolean).join(t("common.comma"))
        : t("moderator.dash.sinceBefore");
  const change = next - bad.length;
  const clouded = [...new Set(unclear.map((f) => f.farmId))];
  const lastClear = newestPicture(unclear);
  const farmName = shown(unclear[0]?.farmName ?? "");
  const unclearSub = !unclear.length
    ? t("moderator.dash.allClear")
    : clouded.length > 1
      ? t("moderator.dash.farms", { count: clouded.length })
      : lastClear
        ? t("moderator.dash.lastOne", { farm: farmName, date: longDate(lastClear, i18n.language) })
        : t("moderator.dash.noneYet", { farm: farmName });

  const counts = [t("moderator.dash.farms", { count: farms.length }), t("moderator.farmLine", { count: fields.length })].join(t("common.comma"));

  return (
    <RolePage
      title={t("top.moderator.bad", { count: bad.length })}
      sub={newest ? `${counts}. ${t("moderator.dash.newest", { date: longDate(newest, i18n.language) })}` : counts}
      wideActions={<ExportButton file="parcels" parcels={listed} withFarm />}
    >
      <View style={{ flexDirection: "row", gap: space.lg }}>
        <Stat label={t("state.notHealthy")} icon="stressed" tone="warning" value={bad.length} sub={t("moderator.dash.ofParcels", { count: fields.length })} />
        <Stat label={t("moderator.worse")} icon="critical" tone={worse.length ? "warning" : "plain"} value={worse.length} sub={worseSub} />
        <Stat label={t("moderator.dash.expected")} icon="history" tone="plain" value={next} sub={change > 0 ? t("moderator.dash.more", { count: change }) : change < 0 ? t("moderator.dash.fewer", { count: -change }) : t("moderator.dash.same")} />
        <Stat label={t("moderator.dash.unclear")} icon="noData" tone="plain" value={unclear.length} sub={unclearSub} />
      </View>

      <View style={{ flexDirection: "row", alignItems: "stretch", gap: space.lg }}>
        <Card title={t("moderator.dash.where")} end={<AppText variant="secondary">{t("moderator.dash.press")}</AppText>} flex={7}>
          <View style={{ flex: 1, minHeight: 360 }}>
            <FarmsMap
              farms={farms.map((farm) => {
                const count = badParcels(farm.parcels, "today").length;
                return {
                  id: farm.id,
                  name: farm.name,
                  parcels: farm.parcels.map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: f.status.today })),
                  count,
                  icon: farm.parcels.some((f) => f.clouds) ? ("noData" as const) : undefined,
                  says: t("moderator.dash.farmBad", { name: shown(farm.name), count }),
                };
              })}
              onOpenParcel={open}
            />
          </View>
        </Card>
        <Card title={trendTitle(trend?.weeks, t, i18n.language)} flex={5}>
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>{!trend ? <Skeleton height={260} /> : trend.weeks.length ? <WeeksChart weeks={trend.weeks} /> : <AppText variant="secondary">{t("moderator.noPicture")}</AppText>}</View>
        </Card>
      </View>

      <Card
        title={t("moderator.dash.all")}
        end={
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
            <ChoiceChips
              value={part}
              onChange={setPart}
              choices={[
                { value: "all" as const, label: t("moderator.showAll", { n: fields.length }) },
                { value: "bad" as const, label: t("moderator.showBad", { n: bad.length }) },
                { value: "worse" as const, label: t("moderator.showWorse", { n: worse.length }) },
              ]}
            />
            {farms.length > 1 ? (
              <PickField small label={t("table.farm")} placeholder={t("moderator.dash.allFarms")} value={farmId} onChange={setFarmId} choices={[{ value: "all", label: t("moderator.dash.allFarms") }, ...farms.map((f) => ({ value: f.id, label: shown(f.name) }))]} />
            ) : null}
          </View>
        }
      >
        <Table
          rows={every ? listed : listed.slice(0, SHOWN)}
          keyOf={(f) => f.id}
          nameOf={(f) => shown(f.name)}
          onOpen={(f) => open(f.id)}
          columns={[
            {
              key: "name",
              title: t("table.parcel"),
              width: 1.8,
              sort: (f) => shown(f.name),
              cell: (f) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <ParcelPicture field={f} size={44} withSquares={fields.length <= MOST_WITH_SQUARES} />
                  <View style={{ flexShrink: 1 }}>
                    <AppText variant="bodyStrong">{f.name}</AppText>
                    {roomy ? null : <AppText variant="caption">{f.farmName}</AppText>}
                  </View>
                </View>
              ),
            },
            ...(roomy ? [{ key: "farm", title: t("table.farm"), width: 1.1, sort: (f: Field) => shown(f.farmName), cell: (f: Field) => shown(f.farmName) }] : []),
            { key: "state", title: t("table.state"), width: 1.5, sort: (f) => -SEVERITY[f.status.today], cell: (f) => <StatusChip status={f.status.today} size="sm" /> },
            {
              key: "score",
              title: t("table.score"),
              width: 0.8,
              sort: (f) => f.health?.score ?? 101,
              cell: (f) => {
                if (!f.health || f.status.today === "transition") return "–"; // a changing season has no score to act on
                const was = before.get(f.id)?.score;
                const moved = was == null ? 0 : Math.round(f.health.score) - Math.round(was);
                return (
                  <AppText variant="bodyStrong">
                    {shown(String(Math.round(f.health.score)))}
                    {moved ? <AppText variant="secondary" color={f.worse ? colors.dangerText : colors.textSecondary}>{`  ${shown(moved > 0 ? `+${moved}` : `−${-moved}`)}`}</AppText> : null}
                  </AppText>
                );
              },
            },
            { key: "next", title: t("moderator.period.nextWeek"), width: 1.4, sort: (f) => -SEVERITY[f.status.nextWeek], cell: (f) => <Expected field={f} /> },
            { key: "crop", title: t("table.crop"), width: 1.1, sort: (f) => t(`crop.${f.crop}`), cell: (f) => <CropLabel crop={f.crop} label={t(`crop.${f.crop}`)} /> },
            ...(roomy ? [{ key: "area", title: t("table.area"), width: 0.9, sort: (f: Field) => f.areaHa, cell: (f: Field) => t("farms.feddan", { n: feddan(f.areaHa) }) }] : []),
            {
              key: "picture",
              title: t("moderator.dash.picture"),
              width: 0.8,
              sort: (f) => f.updatedAt,
              cell: (f) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <AppText variant="secondary">{f.updatedAt ? shortDate(f.updatedAt, 0, i18n.language) : "–"}</AppText>
                  {f.clouds ? (
                    <View accessible accessibilityRole="image" accessibilityLabel={t("owner.clouds")}>
                      <Icon name="noData" size={16} color={colors.textSecondary} />
                    </View>
                  ) : null}
                </View>
              ),
            },
          ]}
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg, padding: space.lg }}>
          <View style={{ flex: 1 }}>
            <TrialNote parcels={fields} />
          </View>
          {!every && listed.length > SHOWN ? <Button label={t("moderator.dash.showEvery", { count: listed.length })} kind="secondary" small inline onPress={() => setEvery(true)} /> : null}
        </View>
      </Card>
    </RolePage>
  );
}

/** "Not healthy parcels rose from 1 to 3 since October", from the first and last weeks that show anything. */
function trendTitle(weeks: Week[] | undefined, t: ReturnType<typeof useTranslation>["t"], language: string) {
  const seen = weeks?.filter((w) => w.healthy + w.notHealthy > 0) ?? [];
  if (seen.length < 2) return t("moderator.dash.weeks");
  const [from, to] = [seen[0].notHealthy, seen[seen.length - 1].notHealthy];
  const month = new Date(`${seen[0].week}T12:00:00`).toLocaleDateString(language === "ar" ? "ar-EG" : "en-GB", { month: "long" });
  const values = { from: shown(String(from)), to: shown(String(to)), month };
  return to > from ? t("moderator.dash.rose", values) : to < from ? t("moderator.dash.fell", values) : t("moderator.dash.stayed", values);
}

function Stat({ label, icon, tone, value, sub }: { label: string; icon: IconName; tone: Tone | "plain"; value: number; sub: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityLabel={`${label}: ${shown(String(value))}. ${sub}`} style={{ flex: 1, gap: 2, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <AppText variant="secondary" color={colors.text} style={{ flex: 1, fontFamily: fonts.semibold }}>
          {label}
        </AppText>
        <Lead icon={icon} tone={tone === "plain" ? undefined : tone} size={36} />
      </View>
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 28 }}>{String(value)}</AppText>
      <AppText variant="caption">{sub}</AppText>
    </View>
  );
}

/** A card with a heading, a tool at its end, and what it shows. */
function Card({ title, end, flex, children }: { title: string; end?: ReactNode; flex?: number; children: ReactNode }) {
  const colors = useColors();
  return (
    <View role="region" aria-label={title} style={{ flex, minWidth: 0, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, minHeight: 58, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <AppText variant="section" accessibilityRole="header" style={{ flexGrow: 1, flexShrink: 1 }}>
          {title}
        </AppText>
        {end}
      </View>
      {children}
    </View>
  );
}

/** What the model expects next week: the colour and the word. */
function Expected({ field }: { field: Field }) {
  const { t } = useTranslation();
  const { STATUS } = useLooks();
  const status = field.status.nextWeek;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: STATUS[status].solid }} />
      <AppText variant="secondary" style={{ flexShrink: 1 }}>
        {t(`state.${stateOf(status)}`)}
      </AppText>
    </View>
  );
}
