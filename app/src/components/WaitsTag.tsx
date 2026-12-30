import { useTranslation } from "react-i18next";

import { Tag } from "./Label";

/** "Waiting to send": done on this phone, not on the server yet. */
export function WaitsTag() {
  const { t } = useTranslation();
  return <Tag text={t("queue.waiting")} tone="warning" icon="oldData" />;
}
