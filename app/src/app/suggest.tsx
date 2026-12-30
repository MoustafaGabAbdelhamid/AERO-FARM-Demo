import { useLocalSearchParams } from "expo-router";

import { SuggestScreen } from "@/features/moderator/SuggestScreen";

// /suggest?id=… : a moderator proposes a visit to squares of a parcel.
export default function SuggestRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SuggestScreen id={id} />;
}
