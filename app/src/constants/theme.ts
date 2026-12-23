// AeroFarm design system: every screen takes its colours, sizes and spacing from here.
// Light: "Nile Ink" (contrast and colour-blind safe).

const LIGHT = {
  brand: "#0B3C5D", // Nile Ink: buttons, selected tab, links. Never used on the map.
  onBrand: "#FFFFFF",
  onBrandLink: "#9FD3F0", // a link on a brand-coloured bar (the "Undo" toast)
  text: "#14202B",
  textSecondary: "#4A5560",
  page: "#F4F1E8", // warm paper
  card: "#FFFFFF",
  border: "#E2DCCB", // cards get a border instead of a shadow (shadows vanish in sun)
  pressed: "#ECE8DC", // card background while pressed
  selectedTint: "#E3ECF2", // light brand tint behind a selected option
  placeholder: "#EAE6DA", // loading cards and map placeholder
  warningText: "#8A3A00", // "out of date" messages
  warningTint: "#FFF4E8",
  successText: "#1E6B34",
  attention: "#E4731A", // dashboard tiles that wait for the admin
  crop: "#3F6B2A", // crop icons
  cropNone: "#7A7A72",
  pictureBg: "#EEF0E6", // behind a parcel's small picture
};

export type Palette = typeof LIGHT;

// Dark: "Warm Earth". Warm charcoal and sand text, the night
// version of the warm paper; the same Nile Ink blue (lightened) for buttons. No pure black or pure
// white, to avoid glare. Contrast on cards: text 13.1:1, secondary 7.5:1, button text 9.1:1.
const DARK: Palette = {
  brand: "#9CC4E2",
  onBrand: "#0B1F2E",
  onBrandLink: "#0B3C5D",
  text: "#EDE5D3",
  textSecondary: "#B8AE9B",
  page: "#171512",
  card: "#221F1B",
  border: "#3A342C",
  pressed: "#2C2823",
  selectedTint: "#23303A",
  placeholder: "#2B2722",
  warningText: "#F4B07C",
  warningTint: "#3A2A1C",
  successText: "#8FCB9B",
  attention: "#F0954A",
  crop: "#A9C98A",
  cropNone: "#9E968A",
  pictureBg: "#2B2722",
};

// Screens read colours from here while they draw. applyPalette swaps them all at once, and the
// app then redraws (see src/lib/settings.tsx).
export const colors: Palette = { ...LIGHT };

export function applyPalette(dark: boolean) {
  Object.assign(colors, dark ? DARK : LIGHT);
}

// Readex Pro covers English and Arabic in one family. Only two weights are bundled.
export const fonts = {
  regular: "ReadexPro_400Regular",
  semibold: "ReadexPro_600SemiBold",
} as const;

export const fontSize = {
  title: 28, // screen title
  section: 20,
  body: 17,
  min: 16, // smallest size for anything a farm owner must read
  caption: 15, // captions only
} as const;

export const lineHeight = (size: number) => Math.round(size * 1.6);

// Text may grow with the phone's font setting, but only up to 1.3x so layouts don't break.
export const maxFontScale = 1.3;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { card: 12, pill: 999 } as const;

export const touch = { min: 48, gap: 8 } as const; // dp

// Map squares (used from step 2): status colour at 65% with a white + dark double outline.
export const mapStyle = {
  fillOpacity: 0.65,
  noDataFillOpacity: 0.5,
  innerOutline: "rgba(255, 255, 255, 0.9)",
  innerOutlineWidth: 1.5,
  outerOutline: "rgba(0, 0, 0, 0.4)",
  outerOutlineWidth: 1,
} as const;

// Data older than this many days is shown as out of date.
export const staleAfterDays = 7;
