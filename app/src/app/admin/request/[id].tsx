import { useLocalSearchParams } from "expo-router";

import { RequestScreen } from "@/features/admin/RequestScreen";

// /admin/request/… : one request, with what was sent for it.
export default function RequestRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequestScreen id={id} />;
}
