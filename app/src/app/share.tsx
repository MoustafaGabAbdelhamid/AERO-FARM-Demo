import { useLocalSearchParams } from "expo-router";

import { ShareScreen } from "@/features/fields/ShareScreen";

// /share?id=… : one page about a parcel, to print or to send as a PDF.
export default function ShareRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ShareScreen id={id} />;
}
