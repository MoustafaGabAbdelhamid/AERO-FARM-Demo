import { useLocalSearchParams } from "expo-router";

import { AskScreen } from "@/features/admin/AskScreen";

// /admin/ask : ask for reports. ?inspector=… : from this inspector.
export default function AskRoute() {
  const { inspector } = useLocalSearchParams<{ inspector?: string }>();
  return <AskScreen inspectorId={inspector} />;
}
