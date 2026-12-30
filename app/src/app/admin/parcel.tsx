import { useLocalSearchParams } from "expo-router";

import { ParcelScreen } from "@/features/admin/ParcelScreen";

// /admin/parcel?id=… : a parcel's name and crop.
export default function ParcelRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ParcelScreen key={id} id={id} />;
}
