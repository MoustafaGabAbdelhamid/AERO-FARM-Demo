// The state of a request in a few words: for the inspector ("Rejected: redo it"), or for the admin ("Rejected").
import { useTranslation } from "react-i18next";

import type { IconName } from "@/components/Icon";
import { Tag } from "@/components/Label";
import type { Tone } from "@/components/List";
import type { RequestStatus } from "./inspectionsRepo";

const LOOK: Record<RequestStatus, { tone: Tone; icon: IconName }> = {
  waiting: { tone: "info", icon: "camera" },
  pending: { tone: "plain", icon: "eye" },
  approved: { tone: "success", icon: "healthy" },
  rejected: { tone: "danger", icon: "redo" },
  cancelled: { tone: "plain", icon: "close" },
};

export function StatusLabel({ status, forAdmin = false }: { status: RequestStatus; forAdmin?: boolean }) {
  const { t } = useTranslation();
  return <Tag text={forAdmin ? t(`admin.requests.state.${status}`) : t(`inspect.state.${status}`)} {...LOOK[status]} />;
}
