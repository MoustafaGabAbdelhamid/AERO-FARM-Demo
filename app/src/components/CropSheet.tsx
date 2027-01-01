// Choosing a crop from big buttons with pictures, so it can be done without much reading.
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { radius, space } from "@/constants/theme";
import type { CropChoice } from "@/features/inspector/inspectionsRepo";
import { localName } from "@/lib/i18n";
import { AppText } from "./AppText";
import { CropIcon } from "./CropIcon";
import { Icon } from "./Icon";
import { Sheet } from "./Popup";
import { useColors } from "@/lib/settings";

export const NOTHING_PLANTED = 0;

/** The name of a crop by its number; 0 = nothing planted. */
export function useCropName() {
  const { t } = useTranslation();
  return (crops: CropChoice[], id: number) => {
    if (id === NOTHING_PLANTED) return t("inspect.nothingPlanted");
    const c = crops.find((x) => x.id === id);
    return c ? (c.crop === "none" ? localName(c.nameEn, c.nameAr) : t(`crop.${c.crop}`)) : "";
  };
}

type Props = { visible: boolean; title: string; crops: CropChoice[]; value: number | null; onPick: (id: number) => void; onClose: () => void };

export function CropSheet({ visible, title, crops, value, onPick, onClose }: Props) {
  const colors = useColors();
  const nameOf = useCropName();
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {crops.map((c) => {
          const on = c.id === value;
          return (
            <Pressable
              key={c.id}
              onPress={() => onPick(c.id)}
              accessibilityRole="radio"
              accessibilityLabel={nameOf(crops, c.id)}
              accessibilityState={{ checked: on }}
              style={({ pressed }) => ({
                flexBasis: "46%",
                flexGrow: 1,
                minHeight: 60,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingHorizontal: 14,
                paddingVertical: space.sm,
                borderRadius: radius.card,
                borderWidth: 2,
                borderColor: on ? colors.brand : colors.border,
                backgroundColor: on ? colors.selectedTint : pressed ? colors.pressed : colors.card,
              })}
            >
              <CropIcon crop={c.crop} size={28} />
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {nameOf(crops, c.id)}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

/** The box that shows the chosen crop and opens the sheet. */
export function CropField({ label, crops, value, placeholder, onPress }: { label: string; crops: CropChoice[]; value: number | null; placeholder: string; onPress: () => void }) {
  const colors = useColors();
  const nameOf = useCropName();
  const crop = value === NOTHING_PLANTED ? "none" : crops.find((c) => c.id === value)?.crop;
  return (
    <View style={{ gap: 6 }}>
      <AppText variant="bodyStrong">{label}</AppText>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value === null ? placeholder : nameOf(crops, value)}`}
        style={({ pressed }) => ({
          minHeight: 52,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 14,
          borderRadius: radius.card,
          borderWidth: 1.5,
          borderColor: colors.fieldBorder,
          backgroundColor: pressed ? colors.pressed : colors.card,
        })}
      >
        {crop ? <CropIcon crop={crop} size={24} /> : null}
        <AppText variant="body" color={value === null ? colors.textSecondary : colors.text} style={{ flex: 1 }}>
          {value === null ? placeholder : nameOf(crops, value)}
        </AppText>
        <Icon name="openList" size={18} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}
