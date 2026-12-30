import { useLocalSearchParams } from "expo-router";

import { ApprovedReportScreen } from "@/features/moderator/ApprovedReportScreen";

// /approved/… : an approved report, for moderators to read.
export default function ApprovedRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ApprovedReportScreen id={id} />;
}
