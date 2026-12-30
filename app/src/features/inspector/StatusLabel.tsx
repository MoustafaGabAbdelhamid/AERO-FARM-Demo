// The state of a request in a few words.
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
};

export function StatusLabel({ status }: { status: RequestStatus }) {
  const { t } = useTranslation();
  return <Tag text={t(`inspect.state.${status}`)} {...LOOK[status]} />;
}
