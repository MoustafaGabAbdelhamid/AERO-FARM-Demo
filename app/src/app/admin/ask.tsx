import { useLocalSearchParams } from "expo-router";

import { AskScreen } from "@/features/admin/AskScreen";

// /admin/ask?inspector=… : ask this inspector for reports.
export default function AskRoute() {
  const { inspector } = useLocalSearchParams<{ inspector: string }>();
  return <AskScreen inspectorId={inspector} />;
}
