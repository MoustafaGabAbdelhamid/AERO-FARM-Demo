import { useLocalSearchParams } from "expo-router";

import { AdminFarmScreen } from "@/features/admin/AdminFarmScreen";

// /admin/farm?id=… — rename a farm, edit its parcels, or delete it.
export default function AdminFarmRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AdminFarmScreen id={id} />;
}
