import { useLocalSearchParams } from "expo-router";

import { ParcelHistoryScreen } from "@/features/moderator/ParcelHistoryScreen";

// /history?id=… — every week of one parcel as a list (moderators). Tap a week to open it.
export default function HistoryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ParcelHistoryScreen id={id} />;
}
