// Whether the phone asks for reduced motion (Android: Settings → Accessibility → Remove animations), or the learner
// chose Fewer animations in the app's Settings (F4). The phone's setting is read once at start and kept up to date;
// every animation in the app checks this (UI_UX_SPEC §2.4)
import { AccessibilityInfo } from 'react-native';
import { currentSettings } from './recitation/settings';

let reduceMotion = false;

// Reads the phone's setting and follows later changes
export async function loadMotionPreference(): Promise<void> {
  try {
    reduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
  } catch {
    reduceMotion = false;
  }
  AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
    reduceMotion = enabled;
  });
}

// True when animations should be skipped
export function prefersReducedMotion(): boolean {
  return reduceMotion || currentSettings().reduceMotion;
}
