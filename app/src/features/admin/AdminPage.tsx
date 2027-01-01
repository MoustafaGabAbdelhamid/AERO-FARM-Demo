// One of the admin's four main pages: the blue top, with Account as a button in its corner.
import { useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "@/components/Button";
import { RolePage } from "@/components/RolePage";

import { useColors } from "@/lib/settings";

export function AdminPage(props: Omit<ComponentProps<typeof RolePage>, "end">) {
  const colors = useColors();
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <RolePage
      {...props}
      end={<IconButton icon="account" label={t("tabs.account")} color={colors.heroText} fill={colors.heroTile} onPress={() => router.navigate("/account")} />}
    />
  );
}
