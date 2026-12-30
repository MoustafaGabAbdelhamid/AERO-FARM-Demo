// The parcels of a farm as a file for Excel: what this person sees, without phone numbers.
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/Button";
import { tell } from "@/components/Popup";
import { stateOf } from "@/constants/labels";
import { PERIODS } from "@/features/fields/types";
import { arabicOf, englishOf } from "@/lib/names";
import { saveFile } from "@/lib/saveFile";
import { feddan, type Farm } from "./farms";

const cell = (v: string | number) => {
  const text = String(v);
  // A name that starts like a formula must stay a name in Excel.
  const safe = /^[=+\-@\t\r]/.test(text) && typeof v === "string" ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function farmTable(farm: Farm, t: (key: string, args?: object) => string, name: (s: string) => string): string {
  const head = [t("table.parcel"), t("table.crop"), t("export.feddan"), ...PERIODS.map((p) => t(`moderator.period.${p}`)), t("table.score"), t("export.reason"), t("export.picture")];
  const rows = farm.parcels.map((f) => [
    name(f.name),
    t(`crop.${f.crop}`),
    feddan(f.areaHa),
    ...PERIODS.map((p) => t(`state.${stateOf(f.status[p])}`)),
    f.health ? Math.round(f.health.score) : "",
    f.problems.today ? t(`problem.${f.problems.today}`) : "",
    f.updatedAt,
  ]);
  // The mark at the start tells Excel that the letters are Unicode: without it Arabic becomes signs.
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

export function ExportButton({ farm }: { farm: Farm }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const name = (s: string) => (i18n.language === "ar" ? arabicOf(s) : englishOf(s));
  const save = async () => {
    setBusy(true);
    try {
      await saveFile(`${englishOf(farm.name).replace(/[^A-Za-z0-9]+/g, "-") || "farm"}.csv`, farmTable(farm, t as never, name), "text/csv");
    } catch {
      tell({ tone: "danger", icon: "critical", title: t("admin.person.failed") });
    }
    setBusy(false);
  };
  return <Button label={t("export.excel")} icon="report" kind="secondary" small inline onPress={() => void save()} disabled={busy} />;
}
