import { useTranslation } from "react-i18next";

import { LoadingScreen } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";
import { NEEDS_REPORT } from "@/constants/labels";
import { mapStyle } from "@/constants/theme";
import type { ReportRequest } from "@/features/inspector/inspectionsRepo";
import { useFieldSquares } from "../hooks";
import type { Field, FieldSquare } from "../types";
import { FieldMap } from "./FieldMap";

/** One parcel's 10 m squares in their colours. The chosen ones are blue; those already asked can't be chosen. */
export function SquarePicker({ parcel, picked, asked, onToggle }: { parcel: Field; picked: FieldSquare[]; asked: ReportRequest[]; onToggle: (sq: FieldSquare) => void }) {
  const { t } = useTranslation();
  const squares = useFieldSquares(parcel.id);
  if (squares.isPending) return <LoadingScreen map />;
  if (squares.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void squares.refetch()} />;
  if (squares.data.length === 0) return <StateMessage icon="oldData" title="" body={t("admin.requests.noSquares")} />;
  const taken = new Set(asked.map((r) => r.squareKey));
  return (
    <FieldMap
      field={parcel}
      squares={squares.data}
      selected={null}
      onSelect={(sq) => (sq && !taken.has(sq.key) ? onToggle(sq) : undefined)}
      bottomInset={0}
      marks={[
        ...asked.flatMap((r) => (r.square ? [{ key: r.id, corners: r.square, color: mapStyle.asked }] : [])),
        ...picked.map((sq) => ({ key: sq.key, corners: sq.corners, color: NEEDS_REPORT.solid })),
      ]}
    />
  );
}
