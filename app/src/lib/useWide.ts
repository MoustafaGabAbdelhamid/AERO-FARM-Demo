import { Platform, useWindowDimensions } from "react-native";

const WIDE = 1000; // from here on there is room for the side menu and two columns

/** A browser window as wide as a computer's. A narrow one gets the phone's pages. */
export function useWide(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= WIDE;
}
