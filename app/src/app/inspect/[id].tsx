import { useLocalSearchParams } from "expo-router";

import { InspectionFormScreen } from "@/features/inspector/InspectionFormScreen";

// /inspect/<request id> — the report for one request.
export default function InspectRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <InspectionFormScreen requestId={id} />;
}
