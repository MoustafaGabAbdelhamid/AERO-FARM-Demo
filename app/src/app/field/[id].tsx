import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { colors } from "@/constants/theme";
import { useAuth } from "@/features/auth/authStore";
import { FieldScreen } from "@/features/fields/FieldScreen";
import { ModeratorParcelScreen } from "@/features/moderator/ModeratorParcelScreen";

// ?focus=problem opens the map zoomed on the problem area ("Show me where").
// ?week=<run id> (moderators): the parcel as it was in that past week.
export default function FieldRoute() {
  const { id, focus, week } = useLocalSearchParams<{ id: string; focus?: string; week?: string }>();
  const { profile } = useAuth();
  if (!profile) return <View style={{ flex: 1, backgroundColor: colors.page }} />;
  if (profile.role === "moderator" || profile.role === "admin") return <ModeratorParcelScreen id={id} week={week} />;
  return <FieldScreen id={id} focusProblem={focus === "problem"} />;
}
