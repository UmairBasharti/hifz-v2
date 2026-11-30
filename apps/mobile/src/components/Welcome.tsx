// The first launch (UI_UX_SPEC §4), shown once before anything else: what the app does, the choice of Mushaf (Madani or
// Indo-Pak, owner 2026-11-21), the honesty screen (never skipped: automatic feedback can be wrong and is never a
// ruling), the microphone, and the one-time model download, which starts only when the learner agrees (#22). Pictures
// and a few words per step, big buttons, for children and older people alike (O18); every step scrolls when the phone's
// text is large (#33). Back (or the phone's back button) returns to the step before, so any step can be read again
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { AppState, BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TajweedSdk } from 'tajweed-sdk';
import type { Connection } from 'tajweed-sdk';
import { indoPakBismillah, INDOPAK_FAMILY, loadIndoPakFont } from '../data/indopak';
import { bismillahWords, UTHMANIC_FAMILY } from '../data/quran';
import { prefersReducedMotion } from '../motion';
import { prepareModel, useModelState } from '../recitation/model';
import type { ModelState } from '../recitation/model';
import { updateSettings, useSettings } from '../recitation/settings';
import type { MushafStyle } from '../recitation/settings';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';
import { FadeIn } from './Motion';
import { roomyGlyph, withRoom } from './PageWord';

type Step = 'welcome' | 'mushaf' | 'honesty' | 'microphone' | 'model';
const STEPS: Step[] = ['welcome', 'mushaf', 'honesty', 'microphone', 'model'];
type IconName = ComponentProps<typeof Ionicons>['name'];

const APP_ICON = require('../../assets/icon.png') as number;
const SAMPLE_SIZE = 26;
const DEMO_SIZE = 30;
// The demo reveals one word of the Bismillah this often, as if it were being recited
const DEMO_STEP_MS = 650;

// The steps; onDone is called once the learner reaches the end
export function Welcome({ onDone }: { onDone: () => void }) {
  const styles = useStyles();
  const [step, setStep] = useState<Step>('welcome');
  const index = STEPS.indexOf(step);
  const previous = index > 0 ? STEPS[index - 1] : undefined;
  const goBack = previous === undefined ? undefined : () => setStep(previous);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (goBack === undefined) return false;
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [goBack]);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.dots} accessibilityLabel={t('welcome.step', { step: index + 1, count: STEPS.length })}>
        {STEPS.map((dot) => (
          <View key={dot} style={[styles.dot, dot === step && styles.dotCurrent]} />
        ))}
      </View>
      <FadeIn key={step} rise={12} style={styles.stepHost}>
        {step === 'welcome' && <WelcomeStep onNext={() => setStep('mushaf')} />}
        {step === 'mushaf' && <MushafStep onNext={() => setStep('honesty')} onBack={goBack} />}
        {step === 'honesty' && <HonestyStep onNext={() => setStep('microphone')} onBack={goBack} />}
        {step === 'microphone' && <MicrophoneStep onNext={() => setStep('model')} onBack={goBack} />}
        {step === 'model' && <ModelStep onDone={onDone} onBack={goBack} />}
      </FadeIn>
    </SafeAreaView>
  );
}

// What the app does, shown rather than told: the Bismillah's words appear one by one, then three short points
function WelcomeStep({ onNext }: { onNext: () => void }) {
  const styles = useStyles();
  return (
    <StepLayout hero={<Image source={APP_ICON} style={styles.appIcon} accessibilityIgnoresInvertColors />} title={t('welcome.title')} primary={{ label: t('welcome.continue'), onPress: onNext }}>
      <RecitingDemo />
      <View style={styles.points}>
        <Point icon="mic-outline" text={t('welcome.pointRecite')} />
        <Point icon="gift-outline" text={t('welcome.pointFree')} />
        <Point icon="lock-closed-outline" text={t('welcome.pointPrivate')} />
      </View>
    </StepLayout>
  );
}

// The Bismillah being "recited": each word turns from faint to clear in turn, the newest one in the accent colour, and
// the loop starts again. With reduced motion every word simply shows
function RecitingDemo() {
  const styles = useStyles();
  const colors = useColors();
  const words = useMemo(() => bismillahWords().map((word) => word.textUthmani), []);
  const calm = prefersReducedMotion();
  const [heard, setHeard] = useState(calm ? words.length : 0);
  useEffect(() => {
    if (calm) return;
    const timer = setInterval(() => setHeard((count) => (count > words.length ? 0 : count + 1)), DEMO_STEP_MS);
    return () => clearInterval(timer);
  }, [calm, words.length]);
  return (
    <View style={styles.demo} accessible accessibilityLabel={t('welcome.demoCaption')}>
      <Text allowFontScaling={false} style={[styles.demoText, { fontFamily: UTHMANIC_FAMILY }]}>
        {words.map((word, wordIndex) => (
          <Text key={wordIndex} style={{ color: wordColour(wordIndex, heard, colors) }}>
            {wordIndex > 0 ? ' ' : ''}
            {word}
          </Text>
        ))}
      </Text>
      <Text style={styles.demoCaption}>{t('welcome.demoCaption')}</Text>
    </View>
  );
}

// A demo word's colour: faint before it is "said", the accent while it is the newest, then plain ink
function wordColour(wordIndex: number, heard: number, colors: ReturnType<typeof useColors>): string {
  if (wordIndex >= heard) return colors.inkMuted;
  if (wordIndex === heard - 1) return colors.accent;
  return colors.ink;
}

// Which Mushaf to read: two large cards, each showing the Bismillah written in its own script and font, the same size,
// so the difference is easy to see. Changeable later in Settings
function MushafStep({ onNext, onBack }: { onNext: () => void; onBack: (() => void) | undefined }) {
  const styles = useStyles();
  const chosen = useSettings().mushafStyle;
  const [indoPakReady, setIndoPakReady] = useState(false);
  useEffect(() => {
    void loadIndoPakFont().then(() => setIndoPakReady(true));
  }, []);
  return (
    <StepLayout title={t('welcome.chooseMushaf')} primary={{ label: t('welcome.continue'), onPress: onNext }} onBack={onBack}>
      <MushafCard style="madani" chosen={chosen === 'madani'} name={t('welcome.madani')} detail={t('welcome.madaniDetail')} sample={<Sample text={bismillahWords().map((word) => word.textUthmani).join(' ')} fontFamily={UTHMANIC_FAMILY} />} />
      <MushafCard style="indopak" chosen={chosen === 'indopak'} name={t('welcome.indopak')} detail={t('welcome.indopakDetail')} sample={indoPakReady ? <Sample text={indoPakBismillah()} fontFamily={INDOPAK_FAMILY} /> : null} />
      <Text style={styles.note}>{t('welcome.changeLater')}</Text>
    </StepLayout>
  );
}

// A card's Bismillah: one line in the Mushaf's own font, never cut at its tails, not scaled by the phone's text size
function Sample({ text, fontFamily }: { text: string; fontFamily: string }) {
  const styles = useStyles();
  return (
    <Text allowFontScaling={false} style={[styles.sampleText, { fontFamily }, roomyGlyph(SAMPLE_SIZE)]}>
      {withRoom(text)}
    </Text>
  );
}

// One Mushaf to choose: its Bismillah, its name and a line about it; the chosen one is outlined and ticked
function MushafCard({ style, chosen, name, detail, sample }: { style: MushafStyle; chosen: boolean; name: string; detail: string; sample: ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={() => updateSettings({ mushafStyle: style })} style={({ pressed }) => [styles.card, chosen && styles.cardChosen, pressed && styles.pressed]} accessibilityRole="radio" accessibilityState={{ selected: chosen }} accessibilityLabel={t('welcome.mushafLabel', { name, detail })}>
      <View style={styles.sample}>{sample}</View>
      <View style={styles.cardText}>
        <View style={styles.cardNames}>
          <Text style={styles.cardName}>{name}</Text>
          <Text style={styles.cardDetail}>{detail}</Text>
        </View>
        <Ionicons name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={28} color={chosen ? colors.accent : colors.border} />
      </View>
    </Pressable>
  );
}

// The honesty screen (UI_UX_SPEC §4 step 2): always shown on first launch, never skippable. Three short points say
// what the full sentence says: the feedback can be wrong, it does not replace a teacher, it is never a ruling
function HonestyStep({ onNext, onBack }: { onNext: () => void; onBack: (() => void) | undefined }) {
  const styles = useStyles();
  return (
    <StepLayout hero={<IconHero icon="school-outline" />} title={t('welcome.beforeTitle')} primary={{ label: t('welcome.understand'), onPress: onNext }} onBack={onBack}>
      <View style={styles.points}>
        <Point icon="alert-circle-outline" text={t('welcome.honestyWrong')} />
        <Point icon="people-outline" text={t('welcome.honestyTeacher')} />
        <Point icon="hand-left-outline" text={t('welcome.honestyRuling')} />
      </View>
    </StepLayout>
  );
}

// The microphone permission. Once the learner answers yes, the next step follows by itself; after a no, a short
// reassurance and Continue
function MicrophoneStep({ onNext, onBack }: { onNext: () => void; onBack: (() => void) | undefined }) {
  const styles = useStyles();
  const [denied, setDenied] = useState(false);
  const askForMicrophone = async () => {
    const permission = await TajweedSdk.requestMicrophonePermission();
    if (permission.granted) onNext();
    else setDenied(true);
  };
  const primary = denied ? { label: t('welcome.continue'), onPress: onNext } : { label: t('welcome.allowMic'), onPress: () => void askForMicrophone() };
  return (
    <StepLayout hero={<IconHero icon="mic-outline" />} title={t('welcome.micTitle')} primary={primary} onBack={onBack}>
      <View style={styles.points}>
        <Point icon="ear-outline" text={t('welcome.micWhy')} />
        <Point icon="lock-closed-outline" text={t('welcome.micPrivate')} />
      </View>
      {denied && <Text style={styles.note}>{t('welcome.micDenied')}</Text>}
    </StepLayout>
  );
}

// The speech model's one-time download (#22): nothing is fetched until the learner taps Download, on any connection
// (owner, 2026-11-29: no waiting for Wi-Fi); with no connection the app opens and Home offers it later. While it
// downloads the learner can already start
function ModelStep({ onDone, onBack }: { onDone: () => void; onBack: (() => void) | undefined }) {
  const styles = useStyles();
  const model = useModelState();
  const connection = useConnection();
  const action = modelStepAction(model, connection, onDone);
  return (
    <StepLayout hero={<IconHero icon="cloud-download-outline" />} title={t('welcome.modelTitle')} primary={action.primary} secondary={action.secondary} onBack={onBack}>
      <View style={styles.points}>
        <Point icon="download-outline" text={t('welcome.modelSize')} />
        <Point icon="airplane-outline" text={t('welcome.modelOffline')} />
      </View>
      <ModelStatus model={model} connection={connection} />
    </StepLayout>
  );
}

type Action = { label: string; onPress: () => void };

// The model step's buttons for where the download stands and what connection the phone has
function modelStepAction(model: ModelState, connection: Connection, onDone: () => void): { primary: Action; secondary?: Action } {
  const start = { label: t('welcome.start'), onPress: onDone };
  if (model.status === 'ready' || model.status === 'preparing') return { primary: start };
  if (model.status === 'failed') return { primary: { label: t('common.tryAgain'), onPress: () => void prepareModel() }, secondary: { label: t('welcome.later'), onPress: onDone } };
  if (connection === 'none') return { primary: start };
  return { primary: { label: t('model.downloadNow'), onPress: () => void prepareModel() } };
}

// Under the points: the download's progress, a tick when ready, what failed, or that the phone is offline
function ModelStatus({ model, connection }: { model: ModelState; connection: Connection }) {
  const styles = useStyles();
  const colors = useColors();
  if (model.status === 'ready') return <StatusLine icon="checkmark-circle" colour={colors.accent} text={t('welcome.modelReady')} />;
  if (model.status === 'failed') return <StatusLine icon="alert-circle" colour={colors.jali} text={model.error} />;
  if (model.status === 'preparing') {
    return (
      <View style={styles.progressBlock}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(model.progress * 100)}%` }]} />
        </View>
        <Text style={styles.note}>{model.detail}</Text>
        <Text style={styles.note}>{t('welcome.keepsDownloading')}</Text>
      </View>
    );
  }
  if (connection === 'none') return <StatusLine icon="cloud-offline-outline" colour={colors.textSecondary} text={t('welcome.offline')} />;
  return null;
}

// The phone's connection, read again whenever the learner comes back to the app (after turning Wi-Fi on, say)
function useConnection(): Connection {
  const [connection, setConnection] = useState<Connection>(() => TajweedSdk.getConnection());
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') setConnection(TajweedSdk.getConnection());
    });
    return () => subscription.remove();
  }, []);
  return connection;
}

// A big icon in a soft circle, the picture at the top of a step
function IconHero({ icon }: { icon: IconName }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.iconHero}>
      <Ionicons name={icon} size={52} color={colors.accent} />
    </View>
  );
}

// One short point with its icon
function Point({ icon, text }: { icon: IconName; text: string }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.point}>
      <View style={styles.pointIcon}>
        <Ionicons name={icon} size={24} color={colors.accent} />
      </View>
      <Text style={styles.pointText}>{text}</Text>
    </View>
  );
}

// A status line: a coloured icon and a few words
function StatusLine({ icon, colour, text }: { icon: IconName; colour: string; text: string }) {
  const styles = useStyles();
  return (
    <View style={styles.status}>
      <Ionicons name={icon} size={22} color={colour} />
      <Text style={styles.statusText}>{text}</Text>
    </View>
  );
}

type StepLayoutProps = {
  hero?: ReactNode;
  title: string;
  primary: Action;
  secondary?: Action | undefined;
  onBack?: (() => void) | undefined;
  children: ReactNode;
};

// A step: its picture, title and content, scrolling when the text is large (#33), with the buttons always at the
// bottom: an optional second choice above, then Back (after the first step) beside the one big button
function StepLayout({ hero, title, primary, secondary, onBack, children }: StepLayoutProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.step}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {hero !== undefined && <View style={styles.heroHost}>{hero}</View>}
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
        {children}
      </ScrollView>
      <View style={styles.footer}>
        {secondary !== undefined && (
          <Pressable onPress={secondary.onPress} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.secondaryText}>{secondary.label}</Text>
          </Pressable>
        )}
        <View style={styles.buttons}>
          {onBack !== undefined && (
            <Pressable onPress={onBack} style={({ pressed }) => [styles.backButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('welcome.back')}>
              <Ionicons name="chevron-back" size={22} color={colors.ink} />
              <Text style={styles.backText}>{t('welcome.back')}</Text>
            </Pressable>
          )}
          <Pressable onPress={primary.onPress} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.buttonText}>{primary.label}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingTop: 16 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.border },
  dotCurrent: { backgroundColor: colors.accent, width: 22 },
  stepHost: { flex: 1 },
  step: { flex: 1, paddingBottom: 20 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', gap: 18, paddingHorizontal: 28, paddingVertical: 20 },
  heroHost: { alignItems: 'center' },
  appIcon: { width: 96, height: 96, borderRadius: 24 },
  iconHero: { width: 104, height: 104, borderRadius: 52, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  note: { fontSize: 15, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' },
  demo: { alignItems: 'center', gap: 2, paddingVertical: 6, borderRadius: 18, backgroundColor: colors.fill },
  demoText: { fontSize: DEMO_SIZE, lineHeight: DEMO_SIZE * 2, paddingHorizontal: 12, textAlign: 'center', writingDirection: 'rtl', includeFontPadding: false },
  demoCaption: { fontSize: 15, color: colors.textSecondary, paddingBottom: 8, textAlign: 'center' },
  points: { gap: 14 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pointIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  pointText: { flex: 1, fontSize: 18, lineHeight: 25, color: colors.ink },
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  statusText: { flexShrink: 1, fontSize: 16, lineHeight: 22, color: colors.ink },
  progressBlock: { gap: 8 },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.fill, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  card: { borderRadius: 16, borderWidth: 1.5, borderColor: colors.border, padding: 14, gap: 8 },
  cardChosen: { borderColor: colors.accent, backgroundColor: colors.fill },
  sample: { minHeight: 64, alignItems: 'center', justifyContent: 'center' },
  sampleText: { fontSize: SAMPLE_SIZE, lineHeight: SAMPLE_SIZE * 2.2, color: colors.ink, textAlign: 'center', writingDirection: 'rtl', includeFontPadding: false },
  cardText: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardNames: { flex: 1, gap: 2 },
  cardName: { fontSize: 18, fontWeight: '700', color: colors.ink },
  cardDetail: { fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  footer: { paddingHorizontal: 28, gap: 10 },
  secondaryButton: { alignItems: 'center', paddingVertical: 15, borderRadius: 28, borderWidth: 1.5, borderColor: colors.accent },
  secondaryText: { color: colors.accent, fontSize: 18, fontWeight: '600' },
  buttons: { flexDirection: 'row', gap: 12 },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 18, paddingVertical: 16, borderRadius: 28, backgroundColor: colors.fill },
  backText: { fontSize: 18, fontWeight: '600', color: colors.ink },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 16, borderRadius: 28, backgroundColor: colors.accent },
  buttonText: { color: colors.onAccent, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.85 },
}));
