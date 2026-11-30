// The app's navigator: Home, the recitation screen, the Mushaf reader, Settings and About, in the light or dark theme
// the learner chose. The small shared fonts (surah names, frame, icons), the saved settings and the list of juz already
// downloaded load before the first screen draws, so nothing flashes or resets. If any of it fails, a plain screen says so
// with Try again, never a blank screen forever (#18). On first launch the welcome steps, with the honesty screen, cover
// everything until the learner has been through them
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Font from 'expo-font';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Welcome } from '../components/Welcome';
import { loadIndoPakFont } from '../data/indopak';
import { scanInstalledPacks } from '../data/packs';
import { APP_FONTS } from '../data/quran';
import { TRANSLATION_FONTS } from '../data/translations';
import { loadMotionPreference } from '../motion';
import { loadProgress } from '../progress/store';
import { loadLastPlace } from '../recitation/progress';
import { scheduleReminders } from '../recitation/reminders';
import { currentSettings, loadSettings, updateSettings, useSettings } from '../recitation/settings';
import { t } from '../i18n';
import { chooseDeviceLanguage } from '../i18n/language';
import { ThemeProvider, useColors } from '../theme';

// Loads what every screen needs, then shows the stack in the chosen theme
// Home is always the first screen under any other, so Back from a surah or page opened by a link (or a notification)
// goes Home instead of leaving the app (owner, 2026-11-21)
export const unstable_settings = { initialRouteName: 'index' };

// Back after a long time away, the app opens at Home, as production apps do; Home's Continue card offers the last place.
// Back soon, it stays exactly where it was (owner, 2026-11-21: the app had to be cleared from the background to start anew)
const FRESH_START_AFTER_MS = 30 * 60 * 1000;

// Returns to Home when the app comes back after FRESH_START_AFTER_MS or more in the background
function useFreshStartAfterLongAway(): void {
  useEffect(() => {
    let leftAt: number | null = null;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt = Date.now();
      if (state !== 'active' || leftAt === null) return;
      const away = Date.now() - leftAt;
      leftAt = null;
      if (away >= FRESH_START_AFTER_MS && router.canDismiss()) router.dismissAll();
    });
    return () => subscription.remove();
  }, []);
}

// Keeps the screen upright, or lets it turn with the phone, as Settings → Screen rotation says (O9). The app is
// upright by default (app.json); turning is allowed at run time, and the phone's own rotation lock still applies
function useRotationSetting(rotation: 'upright' | 'auto'): void {
  useEffect(() => {
    void applyRotation(rotation);
  }, [rotation]);
}

// Locks the screen upright or unlocks it; a phone that refuses only stays as it is
async function applyRotation(rotation: 'upright' | 'auto'): Promise<void> {
  try {
    if (rotation === 'auto') await ScreenOrientation.unlockAsync();
    else await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
  } catch (error) {
    console.warn(`Setting the screen rotation (${rotation}) failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Loading what every screen needs: still loading, ready, or failed with the reason
type LoadState = { status: 'loading' } | { status: 'ready' } | { status: 'failed'; error: string };

export default function RootLayout() {
  useFreshStartAfterLongAway();
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const settings = useSettings();
  useRotationSetting(settings.rotation);
  useEffect(() => {
    void loadInto(setLoad);
  }, []);
  if (load.status === 'failed') return <StartFailed error={load.error} onRetry={() => void loadInto(setLoad)} />;
  if (load.status === 'loading') return null;
  return (
    <ThemeProvider choice={settings.theme}>
      <AppStack onboarded={settings.onboarded} />
    </ThemeProvider>
  );
}

// The stack with the palette's colours, and the welcome steps over it until first launch is done. With the phone on
// its side, every screen keeps clear of the navigation buttons on one side and the camera on the other (owner,
// 2026-11-29: both covered the page)
function AppStack({ onboarded }: { onboarded: boolean }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  useOpenFromReminder(onboarded);
  return (
    <View style={{ flex: 1, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: colors.surface }}>
      <StatusBar style={colors.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerShadowVisible: false,
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: '600' },
          contentStyle: { backgroundColor: colors.surface },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        {/* No slide and no fade: reciting from the reader opens at once, as the same page (owner, 2026-11-29) */}
        <Stack.Screen name="recite/[surah]" options={{ title: '', headerTitleAlign: 'center', animation: 'none' }} />
        <Stack.Screen name="read/[page]" options={{ title: '', headerTitleAlign: 'center' }} />
        <Stack.Screen name="search" options={{ title: t('title.search') }} />
        <Stack.Screen name="settings" options={{ title: t('title.settings') }} />
        <Stack.Screen name="colours" options={{ title: t('title.colours') }} />
        <Stack.Screen name="about" options={{ title: t('title.about') }} />
        <Stack.Screen name="progress" options={{ title: t('title.progress') }} />
        <Stack.Screen name="help" options={{ title: t('title.help') }} />
        <Stack.Screen name="downloads" options={{ title: t('title.downloads') }} />
        <Stack.Screen name="privacy" options={{ title: t('title.privacy') }} />
      </Stack>
      {!onboarded && (
        <View style={StyleSheet.absoluteFill}>
          <Welcome onDone={() => updateSettings({ onboarded: true })} />
        </View>
      )}
    </View>
  );
}

// A tap on a daily reminder opens what it is about: today's next part of the plan, ready to recite with the words
// hidden (owner, 2026-11-30); a reminder with nothing waiting just opens the app. Only the app's own recitation links
// are followed, and each tap once
function useOpenFromReminder(onboarded: boolean): void {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!onboarded || response === null || response === undefined) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = response.notification.request.content.data?.['url'];
    Notifications.clearLastNotificationResponse();
    if (typeof url === 'string' && url.startsWith('/recite/')) router.push(url);
  }, [response, onboarded]);
}

// Loads everything and reports ready, or what failed
async function loadInto(setLoad: (state: LoadState) => void): Promise<void> {
  setLoad({ status: 'loading' });
  try {
    await loadEverything();
    setLoad({ status: 'ready' });
    // The next days' reminders, set again from today's practice (skipping today once it is practised)
    void scheduleReminders();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(`Starting HifzAI failed: ${detail}`);
    setLoad({ status: 'failed', error: detail });
  }
}

// Picks the phone's language, then reads the fonts, the saved settings, the last place, the progress, the phone's
// reduce-motion setting and which juz are downloaded
async function loadEverything(): Promise<void> {
  chooseDeviceLanguage();
  scanInstalledPacks();
  await Promise.all([Font.loadAsync({ ...APP_FONTS, ...TRANSLATION_FONTS, ...Ionicons.font }), loadSettings(), loadMotionPreference(), loadLastPlace(), loadProgress()]);
  if (currentSettings().mushafStyle === 'indopak') await loadIndoPakFont();
}

// The app could not load what it needs: a plain screen in the phone's light or dark look (the chosen theme may be what
// failed to load), with what failed for a bug report and Try again
function StartFailed({ error, onRetry }: { error: string; onRetry: () => void }) {
  const dark = useColorScheme() === 'dark';
  return (
    <View style={[failedStyles.screen, dark && failedStyles.screenDark]}>
      <Text style={[failedStyles.title, dark && failedStyles.textDark]}>{t('start.failedTitle')}</Text>
      <Text style={[failedStyles.body, dark && failedStyles.textDark]}>{t('start.failedBody')}</Text>
      <Text style={failedStyles.detail} selectable>{error}</Text>
      <Pressable onPress={onRetry} style={({ pressed }) => [failedStyles.button, pressed && failedStyles.pressed]} accessibilityRole="button">
        <Text style={failedStyles.buttonText}>{t('common.tryAgain')}</Text>
      </Pressable>
    </View>
  );
}

// Fixed colours: the theme is not loaded on this screen
const failedStyles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', padding: 28, gap: 14, backgroundColor: '#FFFFFF' },
  screenDark: { backgroundColor: '#111111' },
  title: { fontSize: 22, fontWeight: '700', color: '#111111' },
  body: { fontSize: 16, lineHeight: 23, color: '#111111' },
  textDark: { color: '#F2F2F2' },
  detail: { fontSize: 13, color: '#888888' },
  button: { alignSelf: 'stretch', alignItems: 'center', marginTop: 8, paddingVertical: 14, borderRadius: 24, backgroundColor: '#0F766E' },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
