// The tag on each parcel of the farm map: its name with the sign of its state, or only the sign in a
// small circle when the name would hide too much of the parcel (see labelLayout.ts).
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";
import { STATUS } from "@/constants/labels";
import { fonts, mapStyle } from "@/constants/theme";
import type { MapParcel } from "./farmMapShared";
import type { LabelMode } from "./labelLayout";

export function ParcelLabel({ parcel, mode = "full", size = 22 }: { parcel: MapParcel; mode?: LabelMode; size?: number }) {
  // An inspector's parcels are painted by their request: no sign, because it would tell the model's result.
  const sign = parcel.paint || parcel.outlineOnly ? null : { icon: STATUS[parcel.status].icon, color: mapStyle.sign[parcel.status] };
  if (mode === "icon")
    return (
      <View
        accessible
        accessibilityLabel={parcel.name}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: mapStyle.tag }}
      >
        {sign ? (
          <Icon name={sign.icon} size={Math.round(size * 0.7)} color={sign.color} />
        ) : (
          <View style={{ width: size * 0.4, height: size * 0.4, borderRadius: size * 0.2, backgroundColor: parcel.paint?.solid ?? mapStyle.tagText }} />
        )}
      </View>
    );
  return (
    <View
      accessible
      accessibilityLabel={parcel.name}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, maxWidth: 130, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: mapStyle.tag }}
    >
      {sign ? <Icon name={sign.icon} size={14} color={sign.color} /> : null}
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 13, lineHeight: 20, color: mapStyle.tagText, flexShrink: 1 }} numberOfLines={1} maxFontSizeMultiplier={1}>
        {parcel.name}
      </AppText>
    </View>
  );
}

/** A number on a parcel: how many squares are chosen in it. */
export function CountBadge({ count }: { count: number }) {
  return (
    <View style={{ minWidth: 26, height: 26, paddingHorizontal: 6, borderRadius: 13, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: mapStyle.line, backgroundColor: mapStyle.badge }}>
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: mapStyle.line }}>{String(count)}</AppText>
    </View>
  );
}

/** The farm's name tag, in the middle of the farm on the small map of a farm card. */
export function FarmTag({ name }: { name: string }) {
  return (
    <View style={{ maxWidth: 220, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: mapStyle.tag }}>
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 14, lineHeight: 21, color: mapStyle.tagText }} numberOfLines={1}>
        {name}
      </AppText>
    </View>
  );
}
