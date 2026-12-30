// Admin, on a farm's page: who can see it (tap to open the person), and its original file.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Lead, List, ListRow } from "@/components/List";
import { space } from "@/constants/theme";
import type { Role } from "@/features/auth/authStore";
import { shortDate } from "@/lib/dates";
import { guessEnglish } from "@/lib/names";
import { saveFile } from "@/lib/saveFile";
import { adminRepo, type FarmRow } from "./adminRepo";

const ROLES: Role[] = ["farm_owner", "moderator", "inspector"];

export function FarmAccess({ farmId }: { farmId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const people = useQuery({ queryKey: ["admin", "farmPeople", farmId], queryFn: () => adminRepo.farmPeople(farmId) }).data;
  if (!people) return null;
  const listed = [...people].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.access.title")}
      </AppText>
      {listed.length === 0 ? (
        <AppText variant="secondary">{t("admin.access.nobody")}</AppText>
      ) : (
        <List>
          {listed.map((p) => (
            <ListRow
              key={p.id}
              title={p.name}
              sub={`${t(`account.role.${p.role}`)} · ${p.parcels === null ? t("admin.person.wholeFarm") : t("admin.farms.parcels", { count: p.parcels })}`}
              lead={<Lead icon="account" />}
              onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: p.id } })}
            />
          ))}
        </List>
      )}
    </View>
  );
}

export function FarmFile({ farm }: { farm: FarmRow }) {
  const { t, i18n } = useTranslation();
  const [said, setSaid] = useState<string | null>(null);
  const download = async () => {
    setSaid(null);
    try {
      const text = await adminRepo.farmFile(farm.id);
      await saveFile(`${guessEnglish(farm.nameAr).replace(/[^A-Za-z0-9]+/g, "-") || "farm"}.kml`, text, "application/vnd.google-earth.kml+xml");
    } catch (e) {
      setSaid(t(e instanceof Error && e.message === "not_found" ? "admin.access.noFile" : "admin.person.failed"));
    }
  };
  return (
    <View style={{ gap: space.md }}>
      <AppText variant="section" accessibilityRole="header">
        {t("admin.access.file")}
      </AppText>
      <List>
        <ListRow title={t("admin.access.download")} sub={said ?? t("admin.access.added", { date: shortDate(farm.createdAt.slice(0, 10), 0, i18n.language) })} lead={<Lead icon="report" />} onPress={() => void download()} />
      </List>
    </View>
  );
}
