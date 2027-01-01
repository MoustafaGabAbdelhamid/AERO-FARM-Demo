import { Redirect, useLocalSearchParams } from "expo-router";

import { useAuth } from "@/features/auth/authStore";
import { ShareScreen } from "@/features/fields/ShareScreen";

// /share?id=… : one page about a parcel, to print or to send as a PDF.
export default function ShareRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (useAuth().profile?.role === "admin") return <Redirect href={{ pathname: "/admin/parcel", params: { id } }} />;
  return <ShareScreen id={id} />;
}
