// Keeps what is being typed above the keyboard (owner, 2026-11-29: the keyboard covered the reminder's time; "fix the
// same problem everywhere"). The screen runs edge to edge, so it does not shrink for the keyboard by itself; this pads
// the foot of what it wraps by the keyboard's height while the keyboard is open, and a scrolling list inside then keeps
// the box being typed in view
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, StyleSheet } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

// The wrapper: as large as its place, padded by the keyboard
export function KeyboardSafe({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.fill, style]}>
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
