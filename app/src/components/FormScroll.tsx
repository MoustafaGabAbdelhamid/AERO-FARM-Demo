// A scrolling page with text boxes. When the keyboard opens (or the text grows), the page moves up
// so the box being typed in stays above the keyboard. Same on iPhone and Android.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Platform, ScrollView, StyleSheet, TextInput, type ScrollViewProps } from "react-native";

const ROOM = 24; // space left between the box and the keyboard

export function FormScroll({ contentContainerStyle, onScroll, onContentSizeChange, ...props }: ScrollViewProps) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0); // how far the page is scrolled
  const top = useRef<number | null>(null); // where the keyboard starts on the screen; null = closed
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
