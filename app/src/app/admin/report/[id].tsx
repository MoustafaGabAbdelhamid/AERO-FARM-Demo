import { useLocalSearchParams } from "expo-router";

import { ReportScreen } from "@/features/admin/ReportScreen";

// /admin/report/… : one report to check.
export default function ReportRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReportScreen id={id} />;
}
