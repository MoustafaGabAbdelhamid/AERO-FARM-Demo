import { Redirect, useLocalSearchParams } from "expo-router";

import { useAuth } from "@/features/auth/authStore";
import { ParcelHistoryScreen } from "@/features/moderator/ParcelHistoryScreen";

// /history?id=… — every week of one parcel as a list (moderators). Tap a week to open it.
export default function HistoryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (useAuth().profile?.role === "admin") return <Redirect href={{ pathname: "/admin/parcel", params: { id } }} />;
  return <ParcelHistoryScreen id={id} />;
}
