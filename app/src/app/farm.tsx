import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/features/auth/authStore";
import { InspectorFarmScreen } from "@/features/inspector/InspectorFarmScreen";
import { FarmScreen } from "@/features/moderator/FarmScreen";

// /farm?id=… — one farm's map and details. Inspectors see their report states instead.
export default function FarmRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const role = useAuth().profile?.role;
  if (role === "inspector") return <InspectorFarmScreen farmId={id} />;
  return <FarmScreen farmId={id} />;
}
