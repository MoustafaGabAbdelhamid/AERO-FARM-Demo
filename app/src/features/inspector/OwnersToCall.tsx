// The owners of the parcel, with a Call button, while the request is open. Their numbers are never saved on the phone.
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Linking } from "react-native";

import { Button } from "@/components/Button";
import { Lead, List, ListRow } from "@/components/List";
import { inspectionsRepo } from "./inspectionsRepo";

export function OwnersToCall({ requestId }: { requestId: string }) {
  const { t } = useTranslation();
  const owners = useQuery({ queryKey: ["ownersToCall", requestId], queryFn: () => inspectionsRepo.owners(requestId), gcTime: 0, meta: { private: true } }).data;
  if (!owners || owners.length === 0) return null;
  return (
    <List>
      {owners.map((o, i) => (
        <ListRow
          key={i}
          title={o.name}
          sub={t(o.phone ? "inspect.ownerCall" : "inspect.ownerNoPhone")}
          lead={<Lead icon="account" tone="plain" />}
          end={o.phone ? <Button label={t("inspect.call")} icon="call" kind="secondary" small inline onPress={() => void Linking.openURL(`tel:${o.phone!.replace(/[^+\d]/g, "")}`)} /> : undefined}
        />
      ))}
    </List>
  );
}
