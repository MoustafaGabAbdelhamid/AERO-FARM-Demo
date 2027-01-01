// Parcels as a file for Excel: what this person sees, without phone numbers.
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/Button";
import { tell } from "@/components/Popup";
import { stateOf } from "@/constants/labels";
import { PERIODS } from "@/features/fields/types";
import { arabicOf, englishOf } from "@/lib/names";
import { saveFile } from "@/lib/saveFile";
import type { Field } from "@/features/fields/types";
import { feddan } from "./farms";

const cell = (v: string | number) => {
  const text = String(v);
  // A name that starts like a formula must stay a name in Excel.
  const safe = /^[=+\-@\t\r]/.test(text) && typeof v === "string" ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function parcelTable(parcels: Field[], t: (key: string, args?: object) => string, name: (s: string) => string, withFarm = false): string {
  const head = [t("table.parcel"), ...(withFarm ? [t("export.farm")] : []), t("table.crop"), t("export.feddan"), ...PERIODS.map((p) => t(`moderator.period.${p}`)), t("table.score"), t("export.reason"), t("export.picture")];
  const rows = parcels.map((f) => [
    name(f.name),
    ...(withFarm ? [name(f.farmName)] : []),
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

/** `file`: the file's name without its ending. With more than one farm, each row says which. */
export function ExportButton({ file, parcels, withFarm }: { file: string; parcels: Field[]; withFarm?: boolean }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const name = (s: string) => (i18n.language === "ar" ? arabicOf(s) : englishOf(s));
  const save = async () => {
    setBusy(true);
    try {
      await saveFile(`${englishOf(file).replace(/[^A-Za-z0-9]+/g, "-") || "farm"}.csv`, parcelTable(parcels, t as never, name, withFarm), "text/csv");
    } catch {
      tell({ tone: "danger", icon: "critical", title: t("admin.person.failed") });
    }
    setBusy(false);
  };
  return <Button label={t("export.excel")} icon="report" kind="secondary" small inline onPress={() => void save()} disabled={busy} />;
}
