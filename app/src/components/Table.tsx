// A table for a computer: a click on a column's name sorts by it, a click on a row (or Enter) opens it.
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { fonts, radius, space } from "@/constants/theme";
import { onEnter } from "@/lib/onEnter";
import { AppText } from "./AppText";
import { Icon } from "./Icon";
import { useColors } from "@/lib/settings";

export type Column<T> = {
  key: string;
  title: string;
  width?: number; // a share of the row; default 1
  sort?: (row: T) => string | number; // makes the column sortable
  cell: (row: T) => ReactNode; // words become the table's own text
};

type Props<T> = {
  columns: Column<T>[];
  rows: T[];
  keyOf: (row: T) => string;
  onOpen?: (row: T) => void;
  nameOf?: (row: T) => string; // the row's name for screen readers
  selected?: string;
  start?: { key: string; down?: boolean }; // sorted like this at first; without it: in the order given
};

export function Table<T>({ columns, rows, keyOf, onOpen, nameOf, selected, start }: Props<T>) {
  const colors = useColors();
  const { t, i18n } = useTranslation();
  const [by, setBy] = useState(start ? { key: start.key, down: !!start.down } : null);
  const sorter = columns.find((c) => c.key === by?.key)?.sort;
  const sorted = !sorter
    ? rows
    : [...rows].sort((a, b) => {
        const [x, y] = [sorter(a), sorter(b)];
        const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), i18n.language, { numeric: true });
        return by!.down ? -order : order;
      });
  return (
    <View role="table" style={{ borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" }}>
      <View role="row" style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 44, paddingHorizontal: space.lg, backgroundColor: colors.sunk }}>
        {columns.map((c) => (
          <View key={c.key} role="columnheader" aria-label={c.title} style={{ flex: c.width ?? 1 }}>
            {c.sort ? (
              <Pressable
                role="button"
                accessibilityLabel={t(by?.key === c.key && !by.down ? "table.sortDown" : "table.sortUp", { column: c.title })}
                onPress={() => setBy({ key: c.key, down: by?.key === c.key && !by.down })}
                style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 }}
              >
                <AppText variant="small" color={by?.key === c.key ? colors.brand : colors.textSecondary} style={{ fontFamily: fonts.semibold }}>
                  {c.title}
                </AppText>
                {by?.key === c.key ? <Icon name={by.down ? "less" : "more"} size={14} color={colors.brand} weight="bold" /> : null}
              </Pressable>
            ) : (
              <AppText variant="small" style={{ fontFamily: fonts.semibold }}>
                {c.title}
              </AppText>
            )}
          </View>
        ))}
      </View>
      {sorted.map((row) => {
        const id = keyOf(row);
        const cells = columns.map((c) => {
          const cell = c.cell(row);
          return (
            <View key={c.key} role="cell" style={{ flex: c.width ?? 1, minWidth: 0 }}>
              {typeof cell === "string" || typeof cell === "number" ? <AppText variant="secondary" color={colors.text}>{String(cell)}</AppText> : cell}
            </View>
          );
        });
        const style = { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border } as const;
        return onOpen ? (
          <Pressable
            key={id}
            role="row"
            tabIndex={0}
            aria-selected={selected === id || undefined}
            accessibilityLabel={nameOf?.(row)}
            onPress={() => onOpen(row)}
            {...onEnter(() => onOpen(row))}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({ ...style, backgroundColor: selected === id ? colors.selectedTint : pressed || hovered ? colors.pressed : "transparent" })}
          >
            {cells}
          </Pressable>
        ) : (
          <View key={id} role="row" style={style}>
            {cells}
          </View>
        );
      })}
    </View>
  );
}
