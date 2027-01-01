// The app's few movements, in one place so they all feel the same: short and quiet.
//   Appear         content fades in and rises a little when it first shows (lists: one after another)
//   Skeleton       a soft pulsing block where something is still loading
//   LoadingScreen  a whole screen of them, so no screen opens empty
// People who turned on "reduce motion" on their phone see everything at once, with no movement.
import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { radius, space } from "@/constants/theme";
import { useColors } from "@/lib/settings";

const STEP_MS = 40;
const MOVING = 8; // only the first ones move: the rest are below the screen, and a long list stays light

export function Appear({ index = 0, children }: { index?: number; children: ReactNode }) {
  const still = useReducedMotion();
  if (still || index >= MOVING) return <View>{children}</View>;
  return (
    // A CSS animation over content that is already in its place: if it ever fails to run, the
    // content is simply there.
    <Animated.View
      style={{
        animationName: { from: { opacity: 0, transform: [{ translateY: 10 }] }, to: { opacity: 1, transform: [{ translateY: 0 }] } },
        animationDuration: "220ms",
        animationDelay: `${index * STEP_MS}ms`,
        animationTimingFunction: "ease-out",
        animationFillMode: "backwards",
      }}
    >
      {children}
    </Animated.View>
  );
}

export function Skeleton({ height, style }: { height: number; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const still = useReducedMotion();
  return (
    <Animated.View
      style={[
        { height, borderRadius: radius.card, backgroundColor: colors.placeholder },
        still
          ? null
          : {
              animationName: { from: { opacity: 1 }, to: { opacity: 0.45 } },
              animationDuration: "800ms",
              animationIterationCount: "infinite",
              animationDirection: "alternate",
              animationTimingFunction: "ease-in-out",
            },
        style,
      ]}
    />
  );
}

export function LoadingScreen({ map = false }: { map?: boolean }) {
  const colors = useColors();
  return (
    <View accessibilityState={{ busy: true }} style={{ flex: 1, backgroundColor: colors.page, padding: space.lg, gap: space.md }}>
      <Skeleton height={map ? 300 : 90} />
      <Skeleton height={60} />
      <Skeleton height={130} />
    </View>
  );
}
