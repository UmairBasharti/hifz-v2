// Small, calm entrances: something that appears fades in (and may rise a few points) instead of popping. Skipped when
// the phone asks for reduced motion
import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import type { StyleProp, TextProps, TextStyle, ViewProps, ViewStyle } from 'react-native';
import { prefersReducedMotion } from '../motion';

const DEFAULT_DURATION_MS = 180;

type FadeInProps = ViewProps & { durationMs?: number; rise?: number; style?: StyleProp<ViewStyle> };

// A view that fades in, rising `rise` points, when it first appears
export function FadeIn({ durationMs = DEFAULT_DURATION_MS, rise = 0, style, children, ...rest }: FadeInProps) {
  const progress = useEntrance(durationMs);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] });
  return (
    <Animated.View {...rest} style={[style, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

type FadeInTextProps = TextProps & { durationMs?: number; style?: StyleProp<TextStyle> };

// A text that fades in when it first appears (a word revealed as it is recited)
export function FadeInText({ durationMs = DEFAULT_DURATION_MS, style, children, ...rest }: FadeInTextProps) {
  const progress = useEntrance(durationMs);
  return (
    <Animated.Text {...rest} style={[style, { opacity: progress }]}>
      {children}
    </Animated.Text>
  );
}

// An animated value that runs from 0 to 1 once, on the native thread (at once when motion is reduced)
function useEntrance(durationMs: number): Animated.Value {
  const progress = useRef(new Animated.Value(prefersReducedMotion() ? 1 : 0)).current;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    Animated.timing(progress, { toValue: 1, duration: durationMs, useNativeDriver: true }).start();
  }, [progress, durationMs]);
  return progress;
}
