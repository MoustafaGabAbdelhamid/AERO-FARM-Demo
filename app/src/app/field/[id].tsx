import { Redirect, useLocalSearchParams } from "expo-router";

import { LoadingScreen } from "@/components/Motion";
import { useAuth } from "@/features/auth/authStore";
import { FieldScreen } from "@/features/fields/FieldScreen";
import { ModeratorParcelScreen } from "@/features/moderator/ModeratorParcelScreen";

// ?focus=problem opens the map zoomed on the problem area ("Show me where").
// ?week=<run id> (moderators): the parcel as it was in that past week.
export default function FieldRoute() {
  const { id, focus, week } = useLocalSearchParams<{ id: string; focus?: string; week?: string }>();
  const { profile } = useAuth();
  if (!profile) return <LoadingScreen map />;
  if (profile.role === "admin") return <Redirect href={{ pathname: "/admin/parcel", params: { id } }} />; // no crop health for the admin
  if (profile.role === "moderator") return <ModeratorParcelScreen id={id} week={week} />;
  return <FieldScreen id={id} focusProblem={focus === "problem"} />;
}
