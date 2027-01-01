// The tag on each parcel of the farm map: the sign of its state and its name (where: see labelLayout.ts).
import { View } from "react-native";

import { AppText } from "@/components/AppText";
import { Icon } from "@/components/Icon";
import { STATUS } from "@/constants/labels";
import { fonts, mapStyle } from "@/constants/theme";
import type { MapParcel } from "./farmMapShared";
import { TAG_MAX_W } from "./labelLayout";
import { shown } from "@/lib/names";

export function ParcelLabel({ parcel }: { parcel: MapParcel }) {
  // An inspector's parcels are painted by their request: no sign, because it would tell the model's result.
  const sign = parcel.paint || parcel.outlineOnly ? null : { icon: STATUS[parcel.status].icon, color: mapStyle.sign[parcel.status] };
  return (
    <View
      accessible
      accessibilityLabel={shown(parcel.name)}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, maxWidth: TAG_MAX_W, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: mapStyle.tag }}
    >
      {sign ? <Icon name={sign.icon} size={14} color={sign.color} /> : null}
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 13, lineHeight: 20, color: mapStyle.tagText, flexShrink: 1 }} numberOfLines={1} maxFontSizeMultiplier={1}>
        {parcel.name}
      </AppText>
    </View>
  );
}
