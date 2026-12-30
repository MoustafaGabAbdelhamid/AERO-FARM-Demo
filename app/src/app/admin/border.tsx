import { useLocalSearchParams } from "expo-router";

import { BorderScreen } from "@/features/admin/BorderScreen";

// /admin/border?farm=… : add one parcel. &parcel=… : give that parcel another border.
export default function BorderRoute() {
  const { farm, parcel } = useLocalSearchParams<{ farm: string; parcel?: string }>();
  return <BorderScreen farmId={farm} parcelId={parcel} />;
}
