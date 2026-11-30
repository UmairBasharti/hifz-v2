import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { makeStyles, useColors } from '../theme';

type Props = { share: number; size: number; dots: number; dot: number; label?: string; children: ReactNode };

// A ring of dots, filled clockwise from the top as far as the share goes, with today's minutes in its middle: large on
// Progress, small in Home's Today card (the same ring on both, owner 2026-11-30)
export function GoalRing({ share, size, dots, dot, label, children }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const filled = Math.round(share * dots);
  const radius = (size - dot) / 2;
  return (
    <View style={{ width: size, height: size }} accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      {Array.from({ length: dots }, (_unused, index) => {
        const angle = (index / dots) * Math.PI * 2 - Math.PI / 2;
        const left = size / 2 + Math.cos(angle) * radius - dot / 2;
        const top = size / 2 + Math.sin(angle) * radius - dot / 2;
        return <View key={index} style={[styles.dot, { left, top, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: index < filled ? colors.accent : colors.fill }]} />;
      })}
      <View style={styles.middle}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles(() => StyleSheet.create({
  dot: { position: 'absolute' },
  middle: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
}));
