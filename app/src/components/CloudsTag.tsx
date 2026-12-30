// Beside a state: a newer picture exists, but clouds covered the parcel. The state is the last clear one.
import { useTranslation } from "react-i18next";

import { Tag } from "./Label";

export function CloudsTag({ clouds }: { clouds: boolean | undefined }) {
  const { t } = useTranslation();
  return clouds ? <Tag text={t("owner.clouds")} icon="noData" /> : null;
}
