// The admin's dashboard on a computer: the numbers, what waits, what needs care, the visits and the last
// changes. No crop results here: those are for moderators and farm owners.
import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { FarmsMap } from "@/components/FarmsMap";
import { ChoiceChips } from "@/components/Form";
import { Icon, type IconName } from "@/components/Icon";
import { Tag } from "@/components/Label";
import { Lead, type Tone } from "@/components/List";
import { Skeleton } from "@/components/Motion";
import { Thumbnail } from "@/components/Photo";
import { RolePage } from "@/components/RolePage";
import { fonts, radius, space } from "@/constants/theme";
import { useFields } from "@/features/fields/hooks";
import { useCrops } from "@/features/inspector/hooks";
import type { RequestStatus } from "@/features/inspector/inspectionsRepo";
import { useSuggestions } from "@/features/moderator/suggestionsRepo";
import { listSensors, minutesSince, SENSOR_QUIET_MINUTES } from "@/features/sensors/sensorsRepo";
import { dayAndTime, dayName, daysSince, shortDate } from "@/lib/dates";
import { shown } from "@/lib/names";
import { useColors, useLooks } from "@/lib/settings";
import { useActivity, useChangeText } from "./activity";
import { adminRepo, managedPeople } from "./adminRepo";
import { unfollowed } from "./attention";
import { FirstThree } from "./FirstThree";
import { ReportMarks } from "./ReportMarks";
import { marksOf, otherCrop, useReports, waitsForAdmin } from "./reports";
import { useAllRequests } from "./ReportsScreen";

const SHOWN = 8; // rows of the waiting list

export function AdminDashboard() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data;
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people }).data;
  const reports = useReports();
  const suggestions = useSuggestions();
  const requests = useAllRequests().data;

  const waiting = reports.data?.filter(waitsForAdmin);
  const suggested = suggestions.data?.filter((s) => s.state === "waiting");
  const open = requests?.filter((r) => r.status === "waiting" || r.status === "rejected");
  const managed = people && managedPeople(people);
  const roles = managed && (["farm_owner", "inspector", "moderator"] as const).map((role) => t(`admin.dashboard.${role}`, { count: managed.filter((p) => p.role === role).length })).join(t("common.comma"));
  const openFarms = farms?.filter((f) => !f.archivedAt);
  const empty = !!openFarms && !!managed && (openFarms.length === 0 || managed.length === 0);
  const oldest = waiting?.length ? Math.max(...waiting.map((r) => daysSince(r.receivedAt.slice(0, 10)))) : null;
  const locale = i18n.language === "ar" ? "ar-EG" : "en-GB";

  return (
    <RolePage
      title={!waiting || !suggested ? t("top.loading") : t("top.admin.things", { count: waiting.length + suggested.length })}
      sub={new Date().toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
      wideActions={
        <>
          <Button label={t("admin.dashboard.addPerson")} icon="addPerson" kind="secondary" inline onPress={() => router.push("/admin/person/new")} />
          <Button label={t("admin.dashboard.addFarm")} icon="addFarm" kind="secondary" inline onPress={() => router.push("/admin/import")} />
        </>
      }
    >
      {empty ? <FirstThree farm={!!openFarms?.length} person={!!managed?.length} /> : null}
      <Numbers
        items={[
          { label: t("admin.dashboard.toCheck"), value: waiting?.length, sub: oldest === null ? t("admin.dash.noneWaits") : oldest === 0 ? t("admin.dash.oldestToday") : t("admin.dash.oldest", { count: oldest }), href: "/reports?part=check" },
          { label: t("admin.reports.suggestions"), value: suggested?.length, sub: suggested && (suggested.length ? t("admin.dash.fromModerators", { count: new Set(suggested.map((s) => s.madeBy)).size }) : t("admin.dash.noneWaits")), href: "/reports?part=suggestions" },
          { label: t("admin.dash.openRequests"), value: open?.length, sub: open && t("admin.dash.newRejected", { fresh: shown(String(open.filter((r) => r.status === "waiting").length)), rejected: shown(String(open.filter((r) => r.status === "rejected").length)) }), href: "/reports?part=requests" },
          { label: t("admin.dashboard.people"), value: managed?.length, sub: roles, href: "/people" },
        ]}
      />
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.lg }}>
        <View style={{ flex: 7, minWidth: 0, gap: space.lg }}>
          <Waiting />
          <NeedsAttention />
        </View>
        <View style={{ flex: 5, minWidth: 0, gap: space.lg }}>
          <Where />
          <Visits />
          <Changes />
        </View>
      </View>
    </RolePage>
  );
}

type Number = { label: string; value: number | undefined; sub?: string; href: Href };

/** The four numbers in one strip. Each opens its list. */
function Numbers({ items }: { items: Number[] }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View style={{ flexDirection: "row", borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      {items.map((n, i) => {
        const value = n.value === undefined ? "…" : String(n.value);
        return (
          <Pressable key={n.label} onPress={() => router.push(n.href)} accessibilityRole="button" accessibilityLabel={[`${shown(value)} ${n.label}`, n.sub].filter(Boolean).join(". ")} style={({ pressed }) => ({ flex: 1, gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md, borderStartWidth: i ? 1 : 0, borderColor: colors.border, backgroundColor: pressed ? colors.pressed : "transparent" })}>
            <AppText variant="secondary" style={{ fontFamily: fonts.semibold }}>
              {n.label}
            </AppText>
            <AppText style={{ fontFamily: fonts.semibold, fontSize: 28 }}>{value}</AppText>
            {n.sub ? <AppText variant="caption">{n.sub}</AppText> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A card with a heading, and rows under it. */
function Panel({ title, end, children }: { title: string; end?: ReactNode; children: ReactNode }) {
  const colors = useColors();
  return (
    <View role="region" aria-label={title} style={{ borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, minHeight: 58, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <AppText variant="section" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </AppText>
        {end}
      </View>
      {children}
    </View>
  );
}

function Row({ lead, title, small, sub, end }: { lead: ReactNode; title: string; small?: string; sub?: string; end?: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: 1, borderColor: colors.border }}>
      {lead}
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="bodyStrong">
          {title}
          {small ? <AppText variant="secondary">{`  ${shown(small)}`}</AppText> : null}
        </AppText>
        {sub ? <AppText variant="caption">{sub}</AppText> : null}
      </View>
      {end}
    </View>
  );
}

const Empty = ({ text }: { text: string }) => {
  const colors = useColors();
  return (
    <View style={{ padding: space.lg, borderTopWidth: 1, borderColor: colors.border }}>
      <AppText variant="secondary">{text}</AppText>
    </View>
  );
};

/** Reports to check and suggestions to answer, the longest waiting first. */
function Waiting() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [part, setPart] = useState<"all" | "reports" | "suggestions">("all");
  const reports = useReports().data;
  const suggestions = useSuggestions().data;
  const crops = useCrops().data ?? [];
  const fields = useFields().data ?? [];
  const waiting = reports?.filter(waitsForAdmin) ?? [];
  const suggested = suggestions?.filter((s) => s.state === "waiting") ?? [];
  const when = (iso: string) => dayName(iso, i18n.language, t("activity.today"), t("activity.yesterday"));

  const rows = [
    ...(part === "suggestions" ? [] : waiting).map((r) => {
      const different = otherCrop(r, fields.find((f) => f.id === r.parcelId), crops);
      return {
        at: r.receivedAt,
        row: (first: boolean) => (
          <Row
            key={r.id}
            lead={<Thumbnail path={r.photoPaths[0]} />}
            title={r.parcelName}
            small={r.farmName}
            sub={t("admin.dash.reportFrom", { name: shown(r.inspectorName ?? ""), when: when(r.receivedAt) })}
            end={
              <>
                {different ? <Tag tone="danger" icon="different" text={t("admin.photos.different")} /> : null}
                {marksOf(r).length ? <ReportMarks report={r} /> : null}
                <Button label={t("admin.dash.check")} kind={first ? "primary" : "secondary"} small inline hint={shown(r.parcelName)} onPress={() => router.push({ pathname: "/admin/report/[id]", params: { id: r.id } })} />
              </>
            }
          />
        ),
      };
    }),
    ...(part === "reports" ? [] : suggested).map((s) => ({
      at: s.madeAt,
      row: (first: boolean) => (
        <Row
          key={s.id}
          lead={<Lead icon="todo" size={60} />}
          title={s.parcelName}
          small={s.farmName}
          sub={t("admin.dash.suggestionFrom", { name: shown(s.madeBy), when: when(s.madeAt) })}
          end={
            <>
              <Tag tone="plain" text={t("suggest.squares", { count: s.squares.length })} />
              <Button label={t("admin.dash.answer")} kind={first ? "primary" : "secondary"} small inline hint={shown(s.parcelName)} onPress={() => router.push({ pathname: "/admin/accept/[id]", params: { id: s.id } })} />
            </>
          }
        />
      ),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <Panel
      title={t("admin.dash.waiting")}
      end={
        <ChoiceChips
          value={part}
          onChange={setPart}
          choices={[
            { value: "all" as const, label: `${t("admin.photos.all")} ${waiting.length + suggested.length}` },
            { value: "reports" as const, label: `${t("tabs.reports")} ${waiting.length}` },
            { value: "suggestions" as const, label: `${t("admin.reports.suggestions")} ${suggested.length}` },
          ]}
        />
      }
    >
      {!reports || !suggestions ? <Skeleton height={140} /> : rows.length === 0 ? <Empty text={t("admin.dash.noneWaits")} /> : rows.slice(0, SHOWN).map((r, i) => r.row(i === 0))}
      {rows.length > SHOWN ? <Empty text={t("admin.dash.more", { count: rows.length - SHOWN })} /> : null}
    </Panel>
  );
}

/** One marker for each farm, with what waits there. Parcels without crop health after a press. */
function Where() {
  const { t } = useTranslation();
  const router = useRouter();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data?.filter((f) => !f.archivedAt);
  const fields = useFields().data;
  const reports = useReports().data;
  const suggestions = useSuggestions().data;
  const waitsOn = [...(reports?.filter(waitsForAdmin) ?? []), ...(suggestions?.filter((s) => s.state === "waiting") ?? [])].map((x) => fields?.find((f) => f.id === x.parcelId)?.farmId);
  const onMap = (farms ?? []).map((farm) => {
    const count = waitsOn.filter((id) => id === farm.id).length;
    return {
      id: farm.id,
      name: farm.name,
      parcels: (fields ?? []).filter((f) => f.farmId === farm.id).map((f) => ({ id: f.id, name: f.name, boundary: f.boundary, status: "noData" as const, outlineOnly: true })),
      count,
      says: t("admin.dash.farmWaits", { name: shown(farm.name), count }),
    };
  });
  return (
    <Panel title={t("admin.dash.where")} end={<AppText variant="secondary">{t("admin.dash.pressFarm")}</AppText>}>
      <View style={{ height: 320 }}>{fields && farms ? <FarmsMap farms={onMap} onOpenParcel={(id) => router.push({ pathname: "/admin/parcel", params: { id } })} /> : <Skeleton height={320} />}</View>
    </Panel>
  );
}

type Concern = { key: string; icon: IconName; tone: Tone; title: string; sub?: string; go?: { label: string; href: Href } };

function NeedsAttention() {
  const { t, i18n } = useTranslation();
  const colors = useColors();
  const router = useRouter();
  const farms = useQuery({ queryKey: ["admin", "farms"], queryFn: adminRepo.farms }).data?.filter((f) => !f.archivedAt);
  const people = useQuery({ queryKey: ["admin", "people"], queryFn: adminRepo.people }).data;
  const parcels = useQuery({ queryKey: ["admin", "parcels"], queryFn: adminRepo.parcels }).data;
  const access = useQuery({ queryKey: ["admin", "access"], queryFn: adminRepo.everyAccess }).data;
  const warnings = useQuery({ queryKey: ["admin", "warnings"], queryFn: adminRepo.warnings }).data;
  const sensors = useQuery({ queryKey: ["sensors", "all"], queryFn: () => listSensors() }).data;

  const concerns: Concern[] = [];
  /** The first three names, and how many more. */
  const some = (names: string[]) => [...names.slice(0, 3), ...(names.length > 3 ? [t("admin.dash.andMore", { count: names.length - 3 })] : [])].join(t("common.comma"));
  if (warnings?.backup.missing)
    concerns.push({ key: "backup", icon: "critical", tone: "danger", title: t("warn.backup"), sub: warnings.backup.last ? t("warn.backupLast", { date: shortDate(warnings.backup.last.slice(0, 10), 0, i18n.language) }) : t("warn.backupNever") });
  for (const f of warnings?.farmsWithoutPictures ?? [])
    concerns.push({ key: `pictures-${f.id}`, icon: "refresh", tone: "warning", title: t("warn.pictures", { name: f.name }), sub: t("warn.picturesBody"), go: { label: t("admin.dash.see"), href: `/admin/farm?id=${f.id}` } });

  if (farms && people && parcels && access) {
    const here = parcels.filter((p) => farms.some((f) => f.id === p.farmId));
    for (const role of ["farm_owner", "moderator"] as const) {
      const alone = unfollowed(here, access, people, role);
      if (!alone.length) continue;
      const ids = [...new Set(alone.map((p) => p.farmId))];
      const names = some(ids.map((id) => shown(farms.find((f) => f.id === id)?.name ?? "")));
      const moderator = role === "moderator";
      concerns.push({
        key: role,
        icon: moderator ? "todo" : "addFarm",
        tone: "warning",
        title: t(moderator ? "admin.dash.noModerator" : "admin.dash.noOwner", { count: alone.length }),
        sub: moderator ? t("admin.dash.noVisit", { farms: names }) : names,
        go: { label: t("admin.dash.give"), href: ids.length === 1 ? `/admin/farm?id=${ids[0]}` : "/farms" },
      });
    }
  }
  const never = people ? managedPeople(people).filter((p) => !p.lastLogin) : [];
  if (never.length) concerns.push({ key: "never", icon: "oldData", tone: "warning", title: t("admin.dash.neverLogged", { count: never.length }), sub: some(never.map((p) => shown(p.fullName))), go: { label: t("admin.dash.see"), href: never.length === 1 ? `/admin/person/${never[0].id}` : "/people" } });
  for (const s of sensors ?? []) {
    if (!s.isActive || !s.latest || minutesSince(s.latest.measuredAt) <= SENSOR_QUIET_MINUTES) continue;
    concerns.push({ key: `box-${s.id}`, icon: "sensor", tone: "warning", title: t("admin.dash.boxStopped", { name: shown(s.name) }), sub: t("admin.sensors.lastAt", { when: dayAndTime(s.latest.measuredAt, i18n.language) }), go: { label: t("admin.dash.see"), href: "/admin/sensors" } });
  }

  return (
    <Panel
      title={t("admin.dash.attention")}
      end={
        concerns.length ? (
          <View style={{ minWidth: 24, height: 22, paddingHorizontal: 7, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: colors.warningTint }}>
            <AppText variant="caption" color={colors.warningText} style={{ fontFamily: fonts.semibold }}>
              {String(concerns.length)}
            </AppText>
          </View>
        ) : null
      }
    >
      {!access || !people ? (
        <Skeleton height={80} />
      ) : concerns.length === 0 ? (
        <Empty text={t("admin.dash.allWell")} />
      ) : (
        concerns.map((c) => (
          <Row key={c.key} lead={<Lead icon={c.icon} tone={c.tone} size={38} />} title={c.title} sub={c.sub} end={c.go ? <Button label={c.go.label} kind="secondary" small inline hint={c.title} onPress={() => router.push(c.go!.href)} /> : null} />
        ))
      )}
    </Panel>
  );
}

/** Every visit that wasn't cancelled, in one bar. Each part has its name and number under it. */
function Visits() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { STATUS, NEEDS_REPORT, IN_REVIEW } = useLooks();
  const requests = useAllRequests().data?.filter((r) => r.status !== "cancelled");
  // Rejected and approved never touch: their colours look alike to some people.
  const parts: { status: RequestStatus; color: string; icon: IconName }[] = [
    { status: "rejected", color: STATUS.critical.solid, icon: "redo" },
    { status: "waiting", color: NEEDS_REPORT.solid, icon: "camera" },
    { status: "pending", color: IN_REVIEW.solid, icon: "eye" },
    { status: "approved", color: STATUS.healthy.solid, icon: "healthy" },
  ];
  const count = (s: RequestStatus) => requests?.filter((r) => r.status === s).length ?? 0;
  // Said from the admin's side: a request not yet answered is new, and a sent report waits for the admin.
  const named = (s: RequestStatus) => (s === "waiting" ? t("admin.dash.isNew") : s === "pending" ? t("admin.dash.waiting") : t(`admin.requests.state.${s}`));
  const first = requests?.map((r) => r.requestedAt).sort()[0];
  const month = first ? new Date(first).toLocaleDateString(i18n.language === "ar" ? "ar-EG" : "en-GB", { month: "long" }) : "";
  return (
    <Panel title={requests?.length ? t("admin.dash.visits", { count: requests.length, month }) : t("admin.dash.noVisits")} end={<Button label={t("activity.seeAll")} kind="quiet" small inline onPress={() => router.push("/reports?part=requests")} />}>
      {!requests ? (
        <Skeleton height={80} />
      ) : requests.length ? (
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md }}>
          <View aria-hidden style={{ flexDirection: "row", gap: 2, height: 22, borderRadius: 4, overflow: "hidden" }}>
            {parts.map((p) => (count(p.status) ? <View key={p.status} style={{ flex: count(p.status), backgroundColor: p.color }} /> : null))}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: space.sm, columnGap: space.lg }}>
            {parts.map((p) => (
              <View key={p.status} accessible accessibilityLabel={`${named(p.status)}: ${count(p.status)}`} style={{ flexDirection: "row", alignItems: "center", gap: 7, minWidth: "42%", flexGrow: 1 }}>
                <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: p.color }} />
                <Icon name={p.icon} size={16} color={p.color} />
                <AppText variant="secondary" style={{ flex: 1 }}>
                  {named(p.status)}
                </AppText>
                <AppText variant="bodyStrong">{String(count(p.status))}</AppText>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </Panel>
  );
}

function Changes() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const changes = useActivity().data?.slice(0, 4) ?? [];
  const text = useChangeText();
  return (
    <Panel title={t("activity.last")} end={<Button label={t("activity.seeAll")} kind="quiet" small inline hint={t("activity.last")} onPress={() => router.push("/admin/activity")} />}>
      {changes.length ? changes.map((c) => <Row key={c.id} lead={<Lead icon={c.icon} tone={c.tone} size={38} />} title={text(c)} sub={[c.who, ...c.about, dayAndTime(c.at, i18n.language)].filter(Boolean).join(" · ")} />) : <Empty text={t("admin.dash.noChanges")} />}
    </Panel>
  );
}
