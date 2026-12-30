import { Platform } from "react-native";

/** In the browser, Enter works on our links and table rows too, not only on buttons. */
export const onEnter = (act: () => void) => (Platform.OS === "web" ? ({ onKeyDown: (e: { key: string; target: unknown; currentTarget: unknown }) => e.key === "Enter" && e.target === e.currentTarget && act() } as object) : null);
