// The word sheet (UI_UX_SPEC §5.5), opened by tapping any word in practice (owner, 2026-11-21): the word large, as the
// page draws it (#73: the Indo-Pak text on Indo-Pak pages, the word's own glyph on Madani pages), and under it the letter
// a possible slip is about, in red, when it can be placed for certain; one plain line about the word; for each finding a
// small card "Expected → Heard"; then the comparison side by side, Correct (the word's clear recording, not while the
// microphone is on) and Yours (the learner's own take), and Practise this ayah. The footer says automatic feedback can
// be wrong. Wording follows §5.6: "possible", never "wrong"
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Vocabulary } from '@hifzai/engine';
import type { ComponentProps } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { INDOPAK_FAMILY, isIndoPakFontLoaded } from '../data/indopak';
import { isPageFontLoaded, pageFontFamily, UTHMANIC_FAMILY } from '../data/quran';
import type { AppWord } from '../data/quran';
import type { WordView } from '../recitation/controller';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { markName, namingFor, soundName } from '../recitation/harakat';
import type { HarakatNaming } from '../recitation/harakat';
import { playWordAudio, stopWordAudio } from '../recitation/listen';
import { useSettings } from '../recitation/settings';
import { slipLetter } from '../recitation/slip-letter';
import { makeStyles, useColors } from '../theme';
import { BottomSheet } from './BottomSheet';
import { UNCLIPPED, withRoom } from './PageWord';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Props = {
  word: AppWord;
  state: WordView;
  vocabulary: Vocabulary;
  // The sounds the model expects for the word, by name; null when it is said in several parts
  units: string[] | null;
  // The learner's own recitation of the word can be played (it was heard, and the take is kept)
  canReplay: boolean;
  // Plays the learner's own recitation of the word; returns how long it plays in ms (0 when none of it is kept)
  onReplay: () => number;
  onStopReplay: () => void;
  // The microphone is on: the word's recording waits, since the microphone would hear it
  micOn: boolean;
  // Starts a session over just this word's ayah (not offered for the Bismillah)
  onPractiseAyah: (() => void) | undefined;
  // Something extra may have been said after the word (the + after it)
  addedAfter: boolean;
  onClose: () => void;
};

// What kind of possible slip each finding class is, in plain words
const CLASS_WORDING: Record<string, PlainKey> = {
  vowel_sub: 'word.vowelChanged',
  vowel_del: 'word.vowelMissing',
  vowel_ins: 'word.vowelAdded',
  short_to_long: 'word.heldTooLong',
  long_to_short: 'word.cutShort',
  cons_sub: 'word.letterChanged',
  cons_del: 'word.letterMissing',
  insertion: 'word.somethingAdded',
};

// The sheet
export function WordSheet({ word, state, vocabulary, units, canReplay, onReplay, onStopReplay, micOn, onPractiseAyah, addedAfter, onClose }: Props) {
  const styles = useStyles();
  const colors = useColors();
  // Vowel names as the learner knows them: zabar, zer, pesh with the Indo-Pak Mushaf (O12)
  const naming = namingFor(useSettings().mushafStyle);
  return (
    <BottomSheet label={t('sheet.wordDetails')} onClose={onClose}>
      <View style={styles.content}>
        <WordWithSlip word={word} state={state} vocabulary={vocabulary} units={units} />
        {headline(state, addedAfter) !== '' && <Text style={styles.headline}>{headline(state, addedAfter)}</Text>}
        {addedAfter && <Text style={styles.headline}>{t('word.headAddedAfter')}</Text>}
        {state.findings.map((finding, index) => (
          <View key={index} style={styles.finding}>
            <Text style={styles.findingKind}>{t(CLASS_WORDING[finding.siteClass] ?? 'word.possibleSlip')}</Text>
            <View style={styles.findingRow}>
              <Sound label={t('word.expected')} name={finding.expected < 0 ? expectedNothing(finding.siteClass, naming) : unitName(vocabulary, finding.expected, naming)} />
              <Ionicons name="arrow-forward" size={18} color={colors.textSecondary} />
              <Sound label={t('word.heardPossibly')} name={finding.alternative < 0 ? t('word.nothing') : unitName(vocabulary, finding.alternative, naming)} />
            </View>
          </View>
        ))}
        <View style={styles.actions}>
          {micOn ? (
            <Text style={styles.waitNote}>{t('word.stopToHear')}</Text>
          ) : (
            <View style={styles.compare}>
              <SoundButton icon="volume-high" label={t(canReplay ? 'word.correct' : isMarked(state) ? 'word.correctPronunciation' : 'word.hear')} primary onPlay={() => {
                onStopReplay();
                return playWordAudio(word.key);
              }} onStop={stopWordAudio} />
              {canReplay && <ReplayButton onReplay={onReplay} onStop={onStopReplay} />}
            </View>
          )}
          {onPractiseAyah !== undefined && <Action icon="refresh" label={t('word.practiseAyah')} onPress={onPractiseAyah} />}
        </View>
        <Pressable onPress={onClose} hitSlop={8} style={({ pressed }) => [styles.close, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.closeText}>{t('common.close')}</Text>
        </Pressable>
        <Text style={styles.footer}>{t('common.feedbackCanBeWrong')}</Text>
      </View>
    </BottomSheet>
  );
}

// The reader's word sheet: the word large and its clear recording (nothing has been recited there)
export function WordAudioSheet({ word, onClose }: { word: AppWord; onClose: () => void }) {
  const styles = useStyles();
  return (
    <BottomSheet label={t('sheet.word')} onClose={onClose}>
      <View style={styles.content}>
        <SheetWord word={word} />
        <SoundButton icon="volume-high" label={t('word.hear')} primary onPlay={() => playWordAudio(word.key)} onStop={stopWordAudio} />
        <Pressable onPress={onClose} hitSlop={8} style={({ pressed }) => [styles.close, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.closeText}>{t('common.close')}</Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

// One side of "Expected → Heard": a small label over the sound's name
function Sound({ label, name }: { label: string; name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.sound}>
      <Text style={styles.soundLabel}>{label}</Text>
      <Text style={styles.soundName}>{name}</Text>
    </View>
  );
}

// A sound button: tap to play, tap again to stop. While it plays it shows Stop, so one tap never starts a second
// sound; closing the sheet stops it. A plain line says when the recording could not load
function SoundButton({ icon, label, primary, onPlay, onStop }: { icon: IconName; label: string; primary: boolean; onPlay: () => Promise<void>; onStop: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [state, setState] = useState<'idle' | 'playing' | 'failed'>('idle');
  useEffect(() => onStop, [onStop]);
  const press = async () => {
    if (state === 'playing') {
      onStop();
      return;
    }
    setState('playing');
    try {
      await onPlay();
      setState('idle');
    } catch (error) {
      console.warn(`Playing "${label}" failed: ${error instanceof Error ? error.message : String(error)}`);
      setState('failed');
    }
  };
  const ink = primary ? colors.onAccent : colors.ink;
  return (
    <View style={styles.compareSide}>
      <Pressable onPress={() => void press()} style={({ pressed }) => [styles.action, primary && styles.primary, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={state === 'playing' ? t('word.stopLabel', { label }) : label}>
        <Ionicons name={state === 'playing' ? 'stop' : icon} size={20} color={ink} />
        <Text style={[styles.actionText, primary && styles.primaryText]}>{state === 'playing' ? t('word.stop') : label}</Text>
      </Pressable>
      {state === 'failed' && (
        <View style={styles.failedRow}>
          <Ionicons name="cloud-offline-outline" size={18} color={colors.jali} />
          <Text style={styles.failed}>{t('word.recordingFailed')}</Text>
        </View>
      )}
    </View>
  );
}

// "How you said it": the learner's own voice for the word. It shows Stop while it plays (tap to stop), and says so
// plainly when that part of the recitation is no longer kept
function ReplayButton({ onReplay, onStop }: { onReplay: () => number; onStop: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [state, setState] = useState<'idle' | 'playing' | 'gone'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playingNow = useRef(false);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    if (playingNow.current) onStop();
  }, [onStop]);
  const press = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    if (state === 'playing') {
      onStop();
      playingNow.current = false;
      setState('idle');
      return;
    }
    stopWordAudio();
    const lengthMs = onReplay();
    if (lengthMs <= 0) {
      setState('gone');
      return;
    }
    playingNow.current = true;
    setState('playing');
    timer.current = setTimeout(() => {
      playingNow.current = false;
      setState('idle');
    }, lengthMs);
  };
  return (
    <View style={styles.compareSide}>
      <Pressable onPress={press} style={({ pressed }) => [styles.action, state === 'playing' && styles.actionActive, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t(state === 'playing' ? 'word.stopYours' : 'word.howYouSaid')}>
        <Ionicons name={state === 'playing' ? 'stop' : 'person-outline'} size={20} color={colors.ink} />
        <Text style={styles.actionText}>{t(state === 'playing' ? 'word.stop' : 'word.yours')}</Text>
      </Pressable>
      {state === 'gone' && <Text style={styles.waitNote}>{t('word.notKept')}</Text>}
    </View>
  );
}

// A secondary action: an icon and a label, the full width of the sheet
function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={colors.ink} />
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

// The word, large, as the page draws it, and under it the letter of its first placeable possible slip, in red
function WordWithSlip({ word, state, vocabulary, units }: { word: AppWord; state: WordView; vocabulary: Vocabulary; units: string[] | null }) {
  const styles = useStyles();
  const colors = useColors();
  const span = units === null ? null : firstSlipLetter(word, state, vocabulary, units);
  return (
    <View style={styles.wordBox}>
      <SheetWord word={word} />
      {span !== null && (
        <View style={styles.slipLetterRow}>
          <Text style={styles.slipLetterLabel}>{t('word.letterToCheck')}</Text>
          <Text allowFontScaling={false} style={[styles.slipLetter, { color: colors.jali }, UNCLIPPED]}>{word.textUthmani.slice(span.start, span.end)}</Text>
        </View>
      )}
    </View>
  );
}

// The word as the page draws it (#73): its Indo-Pak text in the Indo-Pak font on Indo-Pak pages, its own glyph in its
// page's font on Madani pages; the Uthmani text in the fallback font when neither is at hand (a Bismillah word)
function SheetWord({ word }: { word: AppWord }) {
  const styles = useStyles();
  const indoPak = useSettings().mushafStyle === 'indopak';
  if (indoPak && word.glyph !== null && isIndoPakFontLoaded()) {
    return <Text allowFontScaling={false} style={[styles.word, styles.indoPakWord, UNCLIPPED]}>{withRoom(word.glyph)}</Text>;
  }
  if (!indoPak && word.glyph !== null && word.page !== null && isPageFontLoaded(word.page)) {
    return <Text allowFontScaling={false} style={[styles.word, { fontFamily: pageFontFamily(word.page) }, UNCLIPPED]}>{withRoom(word.glyph)}</Text>;
  }
  return <Text allowFontScaling={false} style={[styles.word, UNCLIPPED]}>{word.textUthmani}</Text>;
}

// The letter of the first finding that can be placed for certain, or null
function firstSlipLetter(word: AppWord, state: WordView, vocabulary: Vocabulary, units: string[]): { start: number; end: number } | null {
  const slipWord = { text: word.textUthmani, units, startsWithHamzatWasl: word.startsWithHamzatWasl, firstOfAyah: word.word === 1 };
  for (const finding of state.findings) {
    const span = slipLetter(slipWord, { siteClass: finding.siteClass, unitIndex: finding.unitIndex, expected: vocabulary.names[finding.expected] ?? '' });
    if (span !== null) return span;
  }
  return null;
}

// True when the word shows a possible slip or a tip
function isMarked(state: WordView): boolean {
  return state.mark === 'skipped' || state.mark === 'wrong' || state.verdict === 'red' || state.verdict === 'amber';
}

// One line about the word as a whole (none for a word not recited yet, nor "No issues" beside a + after it)
function headline(state: WordView, addedAfter: boolean): string {
  if (state.mark === 'hidden') return '';
  if (state.mark === 'skipped') return t('word.headSkipped');
  if (state.mark === 'wrong') return t('word.headDifferent');
  if (state.verdict === 'red') return t('word.headSlip');
  if (state.verdict === 'amber' && state.findings.some((finding) => finding.siteClass === 'cons_sub')) return t('word.headCheckLetter');
  if (state.verdict === 'amber') return t('word.headTip');
  if (state.verdict === 'unclear') return t('word.headUnclear');
  return addedAfter ? '' : t('word.headClean');
}

// A unit as the learner reads it: the letter itself, or the vowel's name
function unitName(vocabulary: Vocabulary, id: number, naming: HarakatNaming): string {
  return soundName(vocabulary.names[id] ?? '?', naming);
}

// What was expected where an extra sound was heard: for an added vowel, the letter's sukūn (jazm in the Indo-Pak
// naming); otherwise nothing
function expectedNothing(siteClass: string, naming: HarakatNaming): string {
  return siteClass === 'vowel_ins' ? markName('sukun', naming) : t('word.nothing');
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  content: { gap: 10 },
  word: { fontFamily: UTHMANIC_FAMILY, fontSize: 44, lineHeight: 88, textAlign: 'center', color: colors.ink },
  indoPakWord: { fontFamily: INDOPAK_FAMILY, fontSize: 40, lineHeight: 96 },
  wordBox: { alignItems: 'center' },
  slipLetterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -6 },
  slipLetterLabel: { fontSize: 14, color: colors.textSecondary },
  slipLetter: { fontFamily: UTHMANIC_FAMILY, fontSize: 34, lineHeight: 60 },
  compare: { flexDirection: 'row', gap: 10 },
  compareSide: { flex: 1, gap: 4 },
  headline: { fontSize: 18, fontWeight: '700', color: colors.ink, textAlign: 'center', marginTop: -8 },
  finding: { borderRadius: 14, backgroundColor: colors.fill, padding: 12, gap: 8 },
  findingKind: { fontSize: 14, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  findingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  sound: { alignItems: 'center', minWidth: 90 },
  soundLabel: { fontSize: 12, color: colors.textSecondary },
  soundName: { fontSize: 20, fontWeight: '600', color: colors.ink },
  actions: { gap: 10, marginTop: 4 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 25, backgroundColor: colors.fill },
  actionText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  primary: { backgroundColor: colors.accent },
  actionActive: { borderWidth: 2, borderColor: colors.accent },
  primaryText: { color: colors.onAccent },
  failedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  failed: { flexShrink: 1, fontSize: 13, color: colors.jali },
  waitNote: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  close: { alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 8 },
  closeText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  footer: { fontSize: 12, color: colors.unclear, textAlign: 'center' },
  pressed: { opacity: 0.8 },
}));
