import { useLocalSearchParams } from "expo-router";

import { AcceptScreen } from "@/features/admin/AcceptScreen";

// /admin/accept/… : a moderator's suggestion becomes a request.
export default function AcceptRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AcceptScreen id={id} />;
}
