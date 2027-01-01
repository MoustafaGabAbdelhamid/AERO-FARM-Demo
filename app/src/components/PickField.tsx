// One choice from a longer list: a box that shows it, and a sheet with all of them.
import { useState } from "react";
import { Pressable, View } from "react-native";

import { radius } from "@/constants/theme";
import { AppText } from "./AppText";
import { Icon } from "./Icon";
import { ChoiceMark, List, ListRow } from "./List";
import { Sheet } from "./Popup";
import { useColors } from "@/lib/settings";

type Props<T> = { label: string; title?: string; placeholder: string; choices: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void; small?: boolean }; // small: in a bar of filters, without the label above

export function PickField<T extends string | number>({ label, title, placeholder, choices, value, onChange, small }: Props<T>) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const chosen = choices.find((c) => c.value === value)?.label;
  return (
    <View style={{ gap: 6 }}>
      {small ? null : <AppText variant="bodyStrong">{label}</AppText>}
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen ?? placeholder}`}
        style={({ pressed }) => ({
          minHeight: small ? 42 : 52,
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
        <AppText variant={small ? "secondary" : "body"} color={chosen ? colors.text : colors.textSecondary} style={{ flexGrow: 1 }}>
          {chosen ?? placeholder}
        </AppText>
        <Icon name="openList" size={18} color={colors.textSecondary} />
      </Pressable>
      <Sheet visible={open} title={title ?? label} onClose={() => setOpen(false)}>
        <List>
          {choices.map((c) => (
            <ListRow
              key={String(c.value)}
              title={c.label}
              role="radio"
              selected={c.value === value}
              end={<ChoiceMark on={c.value === value} one />}
              onPress={() => {
                onChange(c.value);
                setOpen(false);
              }}
            />
          ))}
        </List>
      </Sheet>
    </View>
  );
}
