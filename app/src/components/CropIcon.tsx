// A picture for each crop, so a parcel's crop is recognised without reading.
// Icons from Material Community Icons (bundled with Expo). Potato, onion and sugar beet have no
// icon of their own there yet, so they share the "sprout" picture; the crop name is always
// written next to it.
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { ComponentProps } from "react";
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { colors, space } from "@/constants/theme";
import type { Crop } from "@/features/fields/types";

type GlyphName = ComponentProps<typeof MaterialCommunityIcons>["name"];

const CROP_GLYPH: Record<Crop, GlyphName> = {
  wheat: "barley",
  clover: "clover",
  maize: "corn",
  citrus: "fruit-citrus",
  potato: "sprout",
  sugarBeet: "sprout",
  onion: "sprout",
  rice: "rice",
  cotton: "flower",
  grass: "grass",
  none: "minus-circle-outline",
};

// Earthy green for crops, grey for "nothing planted" (from the theme, so dark mode works).

export function CropIcon({ crop, size = 22, color }: { crop: Crop; size?: number; color?: string }) {
  return (
    <MaterialCommunityIcons
      name={CROP_GLYPH[crop] ?? "sprout"}
      size={size}
      color={color ?? (crop === "none" ? colors.cropNone : colors.crop)}
    />
  );
}

/** Crop icon + crop name on one line, e.g. "🌾 Wheat". */
export function CropLabel({ crop, label, size = 18 }: { crop: Crop; label: string; size?: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
      <CropIcon crop={crop} size={size} />
      <AppText variant="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
        {label}
      </AppText>
    </View>
  );
}
