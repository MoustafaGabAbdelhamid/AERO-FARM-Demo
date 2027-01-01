import { FarmsScreen } from "@/features/admin/FarmsScreen";
import { useAuth } from "@/features/auth/authStore";
import { ModeratorFarmsScreen } from "@/features/moderator/ModeratorHomeScreen";

// The admin keeps the farms here; a moderator, on a computer, looks through theirs.
export default function FarmsRoute() {
  return useAuth().profile?.role === "moderator" ? <ModeratorFarmsScreen /> : <FarmsScreen />;
}
