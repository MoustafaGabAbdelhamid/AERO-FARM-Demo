import { useLocalSearchParams } from "expo-router";

import { GiveScreen } from "@/features/admin/GiveScreen";

export default function GiveRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <GiveScreen id={id} />;
}
