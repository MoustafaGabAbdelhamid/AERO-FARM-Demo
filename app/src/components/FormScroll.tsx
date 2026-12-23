// A scrolling page with text boxes. When the keyboard opens (or the text grows), the page moves up
// so the box being typed in stays above the keyboard, and it can still be scrolled up and down.
// Swiping down hides the keyboard: on iPhones by pulling it down with the finger; on Android with a
// quick swipe down, or any swipe down at the top of the page.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Platform, ScrollView, StyleSheet, TextInput, type ScrollViewProps } from "react-native";

const FLICK = 0.9; // how fast a swipe must be to hide the keyboard (page points per millisecond)
const ROOM = 24; // space left between the box and the keyboard

export function FormScroll({ contentContainerStyle, onScroll, onContentSizeChange, onScrollBeginDrag, onScrollEndDrag, ...props }: ScrollViewProps) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0); // how far the page is scrolled
  const top = useRef<number | null>(null); // where the keyboard starts on the screen; null = closed
  const drag = useRef({ y: 0, at: 0 }); // where and when the finger started to scroll
  const [height, setHeight] = useState(0);

  const reveal = useCallback(() => {
    if (top.current === null) return; // no keyboard on the screen (always so on the web)
    const input = TextInput.State.currentlyFocusedInput();
    if (!input) return;
    input.measureInWindow((_x, y, _w, h) => {
      if (top.current === null) return;
      const hidden = y + h + ROOM - top.current;
      if (hidden > 0) ref.current?.scrollTo({ y: offset.current + hidden, animated: true });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const shown = Keyboard.addListener("keyboardDidShow", (e) => {
      top.current = e.endCoordinates.screenY;
      setHeight(e.endCoordinates.height);
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      top.current = null;
      setHeight(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  // Once the page has the extra room at its end, move it.
  useEffect(() => {
    if (height === 0) return;
    const timer = setTimeout(reveal, 60);
    return () => clearTimeout(timer);
  }, [height, reveal]);

  const padding = StyleSheet.flatten(contentContainerStyle)?.paddingBottom;
  return (
    <ScrollView
      ref={ref}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "none"}
      onFocus={() => setTimeout(reveal, 80)} // another box, with the keyboard already open
      onScrollBeginDrag={(e) => {
        drag.current = { y: e.nativeEvent.contentOffset.y, at: Date.now() };
        onScrollBeginDrag?.(e);
      }}
      onScrollEndDrag={(e) => {
        onScrollEndDrag?.(e);
        if (Platform.OS !== "android" || top.current === null) return;
        const from = drag.current;
        const y = e.nativeEvent.contentOffset.y;
        const flick = (from.y - y) / Math.max(Date.now() - from.at, 1) > FLICK && from.y - y > 40;
        if (flick || (from.y <= 1 && y <= 1)) Keyboard.dismiss();
      }}
      scrollEventThrottle={16}
      {...props}
      onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y;
        onScroll?.(e);
      }}
      onContentSizeChange={(w, h) => {
        reveal(); // a longer note makes its box taller
        onContentSizeChange?.(w, h);
      }}
      contentContainerStyle={[contentContainerStyle, height > 0 ? { paddingBottom: (typeof padding === "number" ? padding : 0) + height } : null]}
    />
  );
}
