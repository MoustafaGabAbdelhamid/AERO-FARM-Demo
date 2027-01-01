import { useTranslation } from "react-i18next";

import { LoadingScreen } from "@/components/Motion";
import { StateMessage } from "@/components/StateMessage";

import { useFieldSquares } from "../hooks";
import type { Field, FieldSquare } from "../types";
import { FieldMap } from "./FieldMap";
import { useLooks } from "@/lib/settings";

/** One parcel's 10 m squares in their colours. The chosen ones are blue. */
export function SquarePicker({ parcel, picked, onToggle }: { parcel: Field; picked: FieldSquare[]; onToggle: (sq: FieldSquare) => void }) {
  const { NEEDS_REPORT } = useLooks();
  const { t } = useTranslation();
  const squares = useFieldSquares(parcel.id);
  if (squares.isPending) return <LoadingScreen map />;
  if (squares.isError) return <StateMessage icon="offline" title={t("admin.loadError")} body={t("admin.loadErrorBody")} actionLabel={t("common.retry")} onAction={() => void squares.refetch()} />;
  if (squares.data.length === 0) return <StateMessage icon="oldData" title="" body={t("admin.requests.noSquares")} />;
  return (
    <FieldMap
      field={parcel}
      squares={squares.data}
      selected={null}
      onSelect={(sq) => (sq ? onToggle(sq) : undefined)}
      bottomInset={0}
      marks={picked.map((sq) => ({ key: sq.key, corners: sq.corners, color: NEEDS_REPORT.solid }))}
    />
  );
}
