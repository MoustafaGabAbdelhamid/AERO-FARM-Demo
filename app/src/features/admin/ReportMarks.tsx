import { useTranslation } from "react-i18next";

import { Tag } from "@/components/Label";
import type { Inspection } from "@/features/inspector/inspectionsRepo";
import { marksOf } from "./reports";

/** "Old report", "Arrived after cancelling", "From a switched-off person", "Check the place". */
export function ReportMarks({ report }: { report: Inspection }) {
  const { t } = useTranslation();
  return (
    <>
      {marksOf(report).map((m) => (
        <Tag key={m} tone="warning" icon={m === "notReal" ? "gps" : m === "old" ? "oldData" : "info"} text={t(`admin.photos.mark.${m}`)} />
      ))}
    </>
  );
}
