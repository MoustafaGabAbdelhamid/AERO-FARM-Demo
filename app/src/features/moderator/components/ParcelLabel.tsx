// The tag on each parcel of the farm map: the crop icon and the crop name, or only the icon in a
// small circle when the full tag would hide too much of the parcel (see labelLayout.ts).
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { CropIcon } from "@/components/CropIcon";
import { STATUS } from "@/constants/labels";
import { fonts, mapStyle } from "@/constants/theme";
import type { MapParcel } from "./farmMapShared";
import type { LabelMode } from "./labelLayout";

// Tags sit on the satellite picture, so they stay dark text on white in light and dark mode.
const cropColor = (crop: MapParcel["crop"]) => (crop === "none" ? mapStyle.tagCropNone : mapStyle.tagCrop);

export function ParcelLabel({ parcel, mode = "full", size = 22 }: { parcel: MapParcel; mode?: LabelMode; size?: number }) {
  const border = parcel.outlineOnly ? mapStyle.line : (parcel.paint?.border ?? STATUS[parcel.status].border);
  if (mode === "icon")
    return (
      <View
        accessible
        accessibilityLabel={`${parcel.name}, ${parcel.cropLabel}`}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1.5,
          borderColor: border,
          backgroundColor: mapStyle.tag,
        }}
      >
        <CropIcon crop={parcel.crop} size={Math.round(size * 0.6)} color={cropColor(parcel.crop)} />
      </View>
    );
  return (
    <View
      accessible
      accessibilityLabel={`${parcel.name}, ${parcel.cropLabel}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        maxWidth: 96,
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 8,
        borderWidth: 1.5,
        borderColor: border,
        backgroundColor: mapStyle.tag,
      }}
    >
      <CropIcon crop={parcel.crop} size={14} color={cropColor(parcel.crop)} />
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: mapStyle.tagText, flexShrink: 1 }} numberOfLines={1}>
        {parcel.cropLabel}
      </AppText>
    </View>
  );
}

/** A number on a parcel: how many squares are chosen in it. */
export function CountBadge({ count }: { count: number }) {
  return (
    <View style={{ minWidth: 26, height: 26, paddingHorizontal: 6, borderRadius: 13, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: mapStyle.line, backgroundColor: mapStyle.tagBorder }}>
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: mapStyle.line }}>{String(count)}</AppText>
    </View>
  );
}

/** The farm's name tag, in the middle of the farm on the small map of a farm card. */
export function FarmTag({ name }: { name: string }) {
  return (
    <View
      style={{
        maxWidth: 220,
        paddingHorizontal: 10,
        paddingVertical: 3,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: mapStyle.tagBorder,
        backgroundColor: mapStyle.tag,
      }}
    >
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: mapStyle.tagText }} numberOfLines={1}>
        {name}
      </AppText>
    </View>
  );
}
