// Colour tokens (UI_UX_SPEC §2.1): plain white light theme with neutral greys, and a dark theme. The learner picks
// Automatic (follow the phone), Light or Dark in Settings; components read the palette with useColors() and build
// their styles once per palette with makeStyles()
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { useColorScheme } from 'react-native';

export type Palette = {
  scheme: 'light' | 'dark';
  ink: string;
  // Hinted words
  inkMuted: string;
  // Read-along words not recited yet: lighter than ink but still easy to read (AA contrast)
  inkUnread: string;
  surface: string;
  // The Mushaf page
  page: string;
  card: string;
  // The dimmed page behind a sheet
  scrim: string;
  // A light fill for tracks, pills and pressed rows
  fill: string;
  border: string;
  accent: string;
  // The accent's soft tint: the star around a surah number, the mic's level ring, a corrected word's line
  accentSoft: string;
  // Text and icons on an accent-coloured button
  onAccent: string;
  jali: string;
  khafi: string;
  unclear: string;
  textSecondary: string;
  // Warm highlights: the streak's highlights
  warm: string;
};

export const lightColors: Palette = {
  scheme: 'light',
  ink: '#1B1B1B',
  inkMuted: '#B3B3B3',
  inkUnread: '#767676',
  surface: '#FFFFFF',
  page: '#FFFFFF',
  card: '#FFFFFF',
  scrim: 'rgba(0, 0, 0, 0.32)',
  fill: '#F2F3F3',
  border: '#E6E6E6',
  accent: '#0F766E',
  accentSoft: '#9FCBC6',
  onAccent: '#FFFFFF',
  jali: '#C0392B',
  khafi: '#B7791F',
  unclear: '#8A8A8A',
  textSecondary: '#6B6B6B',
  warm: '#E8710A',
};

export const darkColors: Palette = {
  scheme: 'dark',
  ink: '#EDEDED',
  inkMuted: '#6B6B6B',
  inkUnread: '#9A9A9A',
  surface: '#121212',
  page: '#121212',
  card: '#1E1E1E',
  scrim: 'rgba(0, 0, 0, 0.6)',
  fill: '#262626',
  border: '#2E2E2E',
  accent: '#2DD4BF',
  accentSoft: '#1F6F68',
  onAccent: '#062B27',
  jali: '#F87171',
  khafi: '#FBBF24',
  unclear: '#8A8A8A',
  textSecondary: '#A3A3A3',
  warm: '#FB923C',
};

// Automatic follows the phone's light or dark setting
export type ThemeChoice = 'system' | 'light' | 'dark';

const ThemeContext = createContext<Palette>(lightColors);

// Gives every screen the palette for the learner's choice (and the phone's setting, under Automatic)
export function ThemeProvider({ choice, children }: { choice: ThemeChoice; children: ReactNode }) {
  const phoneScheme = useColorScheme();
  const dark = choice === 'dark' || (choice === 'system' && phoneScheme === 'dark');
  return <ThemeContext.Provider value={dark ? darkColors : lightColors}>{children}</ThemeContext.Provider>;
}

// The current palette; a component using it redraws when the theme changes
export function useColors(): Palette {
  return useContext(ThemeContext);
}

// Turns a styles recipe (colors => StyleSheet.create({...})) into a hook that returns the styles for the current
// palette, built once per palette
export function makeStyles<T>(recipe: (colors: Palette) => T): () => T {
  const built = new Map<Palette, T>();
  return function useStyles(): T {
    const colors = useColors();
    const cached = built.get(colors);
    if (cached !== undefined) return cached;
    const styles = recipe(colors);
    built.set(colors, styles);
    return styles;
  };
}
