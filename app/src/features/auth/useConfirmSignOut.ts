// Ask first: a wrong tap shouldn't log out someone who may not remember the password.
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { askFirst } from "@/components/Popup";
import { useAuth } from "@/features/auth/authStore";
import { useDrafts } from "@/features/inspector/drafts";
import { shown } from "@/lib/names";
import { useOutbox } from "@/lib/offline/outbox";

export function useConfirmSignOut(): () => void {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const router = useRouter();
  const waiting = useOutbox().filter((c) => c.state !== "kept").length;
  const half = useDrafts();
  return () => {
    if (waiting > 0)
      return askFirst({ icon: "send", tone: "warning", title: t("account.cantLeave"), body: t("account.cantLeaveBody", { count: waiting }), yes: t("queue.see"), no: t("account.stay"), onYes: () => router.push("/waiting") });
    if (half.length > 0)
      return askFirst({ icon: "camera", tone: "danger", title: t("account.draftTitle", { count: half.length }), body: t("account.draftBody", { names: half.map((d) => shown(d.parcel)).join(", ") }), yes: t("account.draftLeave"), no: t("account.draftStay"), onYes: () => void signOut() });
    askFirst({ icon: "logOut", tone: "warning", title: t("account.signOutTitle"), body: t("account.signOutConfirm"), yes: t("account.signOut"), onYes: () => void signOut() });
  };
}
