// AeroFarm design system: every screen takes its colours, sizes and spacing from here.
// Approved on 30 December 2026. `npm run check:colours` checks that the text can be read and that
// no colour is written anywhere else.
// Light: Nile blue on cool limestone, so that photos and maps stand out.

const LIGHT = {
  brand: "#0A4F6E", // Nile: buttons, selected tab, links
  onBrand: "#FFFFFF",
  onBrandLink: "#9FD9F0", // a link on a brand-coloured bar (the "Undo" toast)
  text: "#0F2027",
  textSecondary: "#475A61",
  page: "#F3F5F0", // limestone
  card: "#FFFFFF",
  sunk: "#E8EDE6", // behind a row of choices, a bar, or a quiet label
  border: "#D3DAD0", // cards get a border instead of a shadow (shadows vanish in sun)
  fieldBorder: "#7C8C90", // text fields: strong enough to see where to tap
  pressed: "#E8EDE6", // card background while pressed
  selectedTint: "#DCEBF1", // light brand tint behind a selected option
  chosen: "#FFFFFF", // the chosen one in a row of choices (on "sunk")
  placeholder: "#E8EDE6", // loading cards and map placeholder
  warningText: "#823700", // "out of date" messages
  warningTint: "#FFF0DE",
  successText: "#14513A",
  successTint: "#E3F4EA",
  dangerText: "#8E1B1B", // something went wrong, or can't be undone
  dangerTint: "#FDECEC",
  danger: "#9E1B1B", // a button for something that can't be undone
  onDanger: "#FFFFFF",
  attention: "#E4731A", // dashboard tiles that wait for the admin
  hero: "#0A4F6E", // the blue top of a role's main page
  heroText: "#FFFFFF",
  heroTextSecondary: "#C6E1EC",
  heroTile: "#0E6187", // the squares on it
  heroButton: "#FFFFFF",
  onHeroButton: "#0A4F6E",
  toast: "#0F2027", // the short message at the bottom
  onToast: "#FFFFFF",
  toastLink: "#9FD9F0",
  crop: "#3F6B2A", // crop icons
  cropNone: "#475A61",
  pictureBg: "#E8EDE6", // behind a parcel's small picture
  scrim: "rgba(6, 20, 27, 0.6)", // over the page, behind a window
  shadow: "rgba(8, 28, 38, 0.22)", // under something that floats
};

export type Palette = typeof LIGHT;

// Dark: the same blue at night. No pure black or pure white, to avoid glare.
const DARK: Palette = {
  brand: "#8ACDE8",
  onBrand: "#06222E",
  onBrandLink: "#0A4F6E",
  text: "#EAF1F0",
  textSecondary: "#A9BABF",
  page: "#0C171B",
  card: "#152429",
  sunk: "#101D22",
  border: "#2C4048",
  fieldBorder: "#6F858D",
  pressed: "#1B2E35",
  selectedTint: "#1B3844",
  chosen: "#1B3844",
  placeholder: "#1B2E35",
  warningText: "#FFC08A",
  warningTint: "#3A2715",
  successText: "#8FE0B5",
  successTint: "#173226",
  dangerText: "#FFA3A3",
  dangerTint: "#3D1A1A",
  danger: "#FF9C9C",
  onDanger: "#3A0A0A",
  attention: "#F0954A",
  hero: "#0B3548",
  heroText: "#F2F8FA",
  heroTextSecondary: "#B4D3E0",
  heroTile: "#12475F",
  heroButton: "#8ACDE8",
  onHeroButton: "#06222E",
  toast: "#EAF1F0",
  onToast: "#0C171B",
  toastLink: "#0A4F6E",
  crop: "#A9C98A",
  cropNone: "#A9BABF",
  pictureBg: "#101D22",
  scrim: "rgba(6, 20, 27, 0.6)",
  shadow: "rgba(0, 0, 0, 0.5)",
};

// Components read them with useColors() (src/lib/settings.tsx), so that they take the new ones at once when
// the person changes the look, without losing what is on the page.
export const PALETTES = { light: LIGHT, dark: DARK };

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
  small: 14, // labels of a few words, and the names in the menu
} as const;

export const lineHeight = (size: number, arabic: boolean) => Math.round(size * (arabic || size < 22 ? 1.6 : 1.4)); // Arabic letters reach further down

// Text may grow with the phone's font setting, but only up to 1.3x so layouts don't break.
export const maxFontScale = 1.3;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { card: 12, chip: 8, pill: 999 } as const;

export const touch = { min: 48, small: 44, gap: 8 } as const; // dp

// A printed page is white, by day and by night.
export const paper = { text: LIGHT.text, quiet: LIGHT.textSecondary, line: LIGHT.border } as const;

// Things drawn on the satellite picture. The picture is the same by day and by night, so these don't
// change in dark mode. Squares: the state's colour at 65% with a white and a dark outline.
export const mapStyle = {
  fillOpacity: 0.65,
  noDataFillOpacity: 0.5,
  innerOutline: "rgba(255, 255, 255, 0.9)",
  innerOutlineWidth: 1.5,
  outerOutline: "rgba(11, 26, 32, 0.6)",
  outerOutlineWidth: 1,
  line: "#FFFFFF", // borders of parcels and of the chosen square
  gridLine: "rgba(255, 255, 255, 0.6)", // between the squares, in the browser's drawing
  ground: "#6E6450", // the browser's drawing, instead of a satellite picture
  asked: "#8A8F94", // a square that already has an open request
  tag: "rgba(12, 23, 27, 0.84)", // names and notes: light text on dark, readable on any land
  tagSolid: "#0C171B",
  tagText: "#FFFFFF",
  photo: "#000000", // behind a photo that fills the screen
  me: "#1A73E8", // the person's own place
  // Giving parcels: the chosen ones, and the ones that somebody has.
  chosen: "#1D6FB5",
  given: "#0B1A20",
  // A farm's marker on the map of all farms: something to do there, or nothing.
  care: "#B4500A",
  quiet: "#4A5A60",
  // The sign of a state on a dark tag.
  sign: { healthy: "#8FE0B5", watch: "#F7CB22", stressed: "#FFA766", critical: "#FF9C9C", noData: "#C4CCD0", transition: "#D8C7A4" },
} as const;

// Data older than this many days is shown as out of date.
export const staleAfterDays = 7;
