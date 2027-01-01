import { Redirect, useLocalSearchParams } from "expo-router";

import { useAuth } from "@/features/auth/authStore";
import { FarmScreen } from "@/features/moderator/FarmScreen";

// /farm?id=… : one farm for moderators. Farm owners and inspectors have their own pages for that.
export default function FarmRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const role = useAuth().profile?.role;
  if (role === "inspector") return <Redirect href={{ pathname: "/map", params: { farm: id } }} />;
  if (role === "farm_owner") return <Redirect href="/" />;
  if (role === "admin") return <Redirect href={{ pathname: "/admin/farm", params: { id } }} />;
  return <FarmScreen farmId={id} />;
}
