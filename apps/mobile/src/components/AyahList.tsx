// The ayah-by-ayah view (C1), one list for the reader and the recitation (owner, 2026-11-29: "I want this view across
// both screens"; only the words get hidden, nothing else changes): one surah's ayahs one under another, each laid out as
// the pages lay them at the size the learner picks in Reading settings (C3), with its number and four icon buttons:
// bookmark, recite from here, listen from here, and ⋯ (reading settings, repeat, copy, share); under the Arabic, the
// transliteration (C4) and the translations (C2) the learner chose. It starts at the ayah the page in view starts with,
// or the first ayah recited ("Earlier ayahs" shows the rest), and ends with the next surah. In a recitation each word of the chosen ayahs is drawn as the page draws it (AyahWords: the page's own
// WordGlyph), the list follows the ayah being recited, and tapping a word does what it does on the page. The Mushaf page
// is the reference: this view works as it does, and differs only in what it shows (owner, 2026-11-30)
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { appSearchData } from '../data/search-data';
import type { IndexRow } from '../data/search';
import { BISMILLAH_GLYPH, QURAN_COMMON_FAMILY, surahInfo } from '../data/quran';
import type { AppAyah, AppSurah, AppWord } from '../data/quran';
import { ayahIndex, isRightToLeft, LATIN_FAMILY, translationFamily, TRANSLITERATION_ID, useShownTexts, useTranslationTexts, useUrduFont } from '../data/translations';
import { TranslationBody } from './TranslationBody';
import type { ShownTranslation } from '../recitation/settings-schema';
import type { AyahRange, WordView } from '../recitation/controller';
import { t } from '../i18n';
import { addBookmark, removeBookmark, useProgress } from '../progress/store';
import { ayahNumberLabel, needsDownload } from '../data/edition';
import { usePackStatuses } from '../data/packs';
import { JuzDownload, surahDownloadTitle } from './JuzDownload';
import { useSettings } from '../recitation/settings';
import { AYAH_TEXT_SIZES, TRANSLATION_TEXT_SIZES } from '../recitation/settings-schema';
import { makeStyles, useColors } from '../theme';
import { AyahScript, ayahTextFor } from './AyahScript';
import { AyahWords } from './AyahWords';
import { indoPakBismillah, INDOPAK_FAMILY } from '../data/indopak';
import type { PageProps } from './PageWord';
import { ReadingSettings } from './ReadingSettings';
import { SurahName } from './SurahName';

// Under an ayah: its transliteration, then each translation the learner chose with its texts, and whether the Urdu
// font is ready, and their text size
export type Meaning = { transliteration: string[] | null; translations: { info: ShownTranslation; texts: string[] }[]; urduFont: boolean; textSize: number };

// Where the list starts (the reader's Dock recites and listens from there)
export type ListPlace = { surah: number; ayah: number };

// A recitation shown in the list (the recite screen): the surah and the ayahs recited, how each word looks now, and
// what the row buttons do there
export type ListRecitation = {
  surah: AppSurah;
  // The Mushaf of those words: the one on screen, which during a switch of Mushaf is not yet the one chosen
  indoPak: boolean;
  range: AyahRange;
  words: Record<string, WordView>;
  latestKey: string | null;
  // The word the list keeps in view (the cursor, or the qari's word)
  followKey: string | null;
  wordsHidden: boolean;
  // "Hide ayah numbers too": with the words hidden, an ayah's number shows once its last word is said
  hideAyahNumbers: boolean;
  peekKeys: string[];
  addedAfter: Record<string, number>;
  // The word the learner is expected to say and the hint ladder's step there (it glimmers, as on the page)
  cursorKey: string | null;
  stuckLevel: number;
  // A different word was just heard in place of this word: it flashes once, as on the page
  buzz: { key: string; count: number } | null;
  onWordPress: (wordKey: string) => void;
  onListenFrom: (ayah: number) => void;
  onReciteFrom: (ayah: number) => void;
  // The microphone is on: the rows' listen and mic wait, and the surah steps are not offered
  busy: boolean;
};

// onMore: an ayah's ⋯ was tapped; the screen opens its sheet over the whole screen, the Dock too. onSurah: Previous or
// Next surah at the end of the list (the screen goes there)
// onWordOpen: the reader's word tap (its sound sheet, as on the pages)
type AyahListProps = { surah: number; startAyah: number; onPlaceChange?: (place: ListPlace) => void; onMore: (row: IndexRow) => void; onSurah: (surah: number) => void; recitation?: ListRecitation; onWordOpen?: (word: AppWord) => void };

// The list for one surah, from startAyah; Previous and Next surah at its end, as on quran.com
export function AyahList({ surah: firstSurah, startAyah, onPlaceChange, onMore, onSurah, recitation, onWordOpen }: AyahListProps) {
  const styles = useStyles();
  const settings = useSettings();
  const [place, setPlace] = useState({ surah: firstSurah, from: startAyah });
  const info = surahInfo(place.surah);
  const rows = useMemo(() => appSearchData(settings.mushafStyle).rows().filter((row) => row[0] === place.surah && row[1] >= place.from), [settings.mushafStyle, place]);
  const size = AYAH_TEXT_SIZES[settings.ayahTextSize] ?? AYAH_TEXT_SIZES[1] ?? 28;
  useEffect(() => onPlaceChange?.({ surah: place.surah, ayah: place.from }), [place, onPlaceChange]);
  const meaning = useMeaning();
  const listRef = useFollowAyah(rows, recitation?.followKey ?? null, recitation?.indoPak ?? settings.mushafStyle === 'indopak');
  const extraData = useMemo(() => [meaning, recitation, size], [meaning, recitation, size]);
  usePackStatuses();
  if (info === undefined) return null;
  // A Madani surah whose juz is not on the phone asks for its download here too, as the Reading pages do, so both views
  // draw the same page fonts (owner, 2026-11-30: Madani showed in this view in the fallback font before any download)
  const waitsForDownload = recitation === undefined && needsDownload(settings.mushafStyle, info);
  return (
    <View style={styles.screen}>
      <FlatList
        ref={listRef}
        key={`${place.surah}:${place.from}`}
        data={waitsForDownload ? [] : rows}
        ListEmptyComponent={waitsForDownload ? <View style={styles.download}><JuzDownload title={surahDownloadTitle(info)} juzs={info.juzs} centred /></View> : undefined}
        keyExtractor={(row) => `${row[0]}:${row[1]}`}
        initialNumToRender={6}
        contentContainerStyle={styles.list}
        onScrollToIndexFailed={(failed) => {
          listRef.current?.scrollToOffset({ offset: failed.averageItemLength * failed.index, animated: false });
          setTimeout(() => listRef.current?.scrollToIndex({ index: failed.index, viewPosition: 0.2, animated: true }), 120);
        }}
        ListHeaderComponent={<ListHead surah={place.surah} from={place.from} onEarlier={() => setPlace({ surah: place.surah, from: 1 })} indoPak={recitation?.indoPak ?? settings.mushafStyle === 'indopak'} bismillahHeard={bismillahHeard(place.surah, recitation)} />}
        extraData={extraData}
        renderItem={({ item }) => <AyahRow row={item} size={size} meaning={meaning} onMore={onMore} recitation={recitation} onWordOpen={onWordOpen} />}
        ListFooterComponent={recitation?.busy === true ? undefined : <SurahSteps surah={place.surah} onSurah={onSurah} />}
      />
    </View>
  );
}

// Keeps the ayah being recited (or played) about a fifth of the way down the list, and the surah card in sight at the
// first ayah; it moves only when the ayah or the Mushaf changes ("Earlier ayahs" is not undone; after a switch of
// Mushaf, whose ayahs are taller or shorter, the list finds the ayah again)
function useFollowAyah(rows: IndexRow[], followKey: string | null, indoPak: boolean) {
  const listRef = useRef<FlatList<IndexRow>>(null);
  const followAyah = followKey === null ? null : Number(followKey.split(':')[1]) || null;
  useEffect(() => {
    if (followAyah === null) return;
    const index = rows.findIndex((row) => row[1] === followAyah);
    if (index === 0) listRef.current?.scrollToOffset({ offset: 0, animated: true });
    if (index > 0) listRef.current?.scrollToIndex({ index, viewPosition: 0.2, animated: true });
  }, [followAyah, indoPak]);
  return listRef;
}

// True while the surah's Bismillah is what was just heard in the recitation (it turns green, as on the page)
function bismillahHeard(surah: number, recitation: ListRecitation | undefined): boolean {
  return recitation !== undefined && recitation.surah.number === surah && recitation.latestKey !== null && recitation.latestKey.startsWith(`${surah}:0:`);
}

// The top of the list (after quran.com): a card with the surah's calligraphic name, its number and name, and how many
// ayahs (Listen and Recite are in the Dock under the list); then the Bismillah when the list starts at the surah's start (not before
// Al-Fatihah, whose first ayah it is, nor At-Tawbah), or "Earlier ayahs" when it starts part-way. The Bismillah is
// written as the page writes it (Indo-Pak script on an Indo-Pak Mushaf) and turns green while it is being said
export function ListHead({ surah, from, onEarlier, indoPak = false, bismillahHeard: heard = false }: { surah: number; from: number; onEarlier?: () => void; indoPak?: boolean; bismillahHeard?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const info = surahInfo(surah);
  if (info === undefined) return null;
  return (
    <View style={styles.head}>
      <View style={[styles.card, { borderColor: colors.border }]}>
        <SurahName surah={surah} size={40} color={colors.ink} />
        <Text style={styles.cardName}>{`${info.number}. ${info.nameSimple}`}</Text>
        <Text style={styles.cardDetail}>{t('reader.surahAyahs', { count: info.ayahCount })}</Text>
      </View>
      {from === 1 && info.bismillahPrefix && (
        <Text allowFontScaling={false} style={[indoPak ? styles.bismillahIndoPak : styles.bismillah, { color: heard ? colors.accent : colors.ink }]} accessibilityLabel={t('reader.bismillahLabel')}>
          {indoPak ? indoPakBismillah() : BISMILLAH_GLYPH}
        </Text>
      )}
      {from > 1 && onEarlier !== undefined && (
        <Pressable onPress={onEarlier} style={({ pressed }) => [styles.earlier, pressed && styles.pressed]} accessibilityRole="button">
          <Ionicons name="arrow-up" size={16} color={colors.accent} />
          <Text style={styles.earlierText}>{t('reader.earlierAyahs')}</Text>
        </Pressable>
      )}
    </View>
  );
}

// The end of the list: Previous surah and Next surah, each with the surah's name (none before Al-Fatihah or after
// An-Nas); also at the end of the recitation's Mushaf pages (owner, 2026-11-30: "add in reading mode too")
export function SurahSteps({ surah, onSurah }: { surah: number; onSurah: (surah: number) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const previous = surahInfo(surah - 1);
  const next = surahInfo(surah + 1);
  return (
    <View style={styles.steps}>
      {previous !== undefined ? (
        <Pressable onPress={() => onSurah(previous.number)} style={({ pressed }) => [styles.step, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('reader.previousSurahLabel', { surah: previous.nameSimple })}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <View style={styles.stepText}>
            <Text style={styles.stepHint}>{t('reader.previousSurah')}</Text>
            <Text style={styles.stepName} numberOfLines={1}>{previous.nameSimple}</Text>
          </View>
        </Pressable>
      ) : (
        <View style={styles.stepEmpty} />
      )}
      {next !== undefined ? (
        <Pressable onPress={() => onSurah(next.number)} style={({ pressed }) => [styles.step, styles.stepNext, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('reader.nextSurahLabel', { surah: next.nameSimple })}>
          <View style={[styles.stepText, styles.stepTextNext]}>
            <Text style={[styles.stepHint, { color: colors.onAccent }]}>{t('reader.nextSurah')}</Text>
            <Text style={[styles.stepName, { color: colors.onAccent }]} numberOfLines={1}>{next.nameSimple}</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.onAccent} />
        </Pressable>
      ) : (
        <View style={styles.stepEmpty} />
      )}
    </View>
  );
}

// One ayah: its number and buttons, then its text at the chosen size, then its transliteration and translations. With
// the words hidden in a recitation its words are unseen in their places until said, as on the page (owner, 2026-11-30:
// the ayah view works as the Mushaf page does; only what is shown differs)
type AyahRowProps = { row: IndexRow; size: number; meaning: Meaning; onMore: (row: IndexRow) => void; recitation?: ListRecitation; onWordOpen?: (word: AppWord) => void };

function AyahRowView({ row, size, meaning, onMore, recitation, onWordOpen }: AyahRowProps) {
  const styles = useStyles();
  const colors = useColors();
  const [surah, ayah, madaniPage, text] = row;
  const settings = useSettings();
  const inSession = recitation !== undefined && ayah >= recitation.range.from && ayah <= recitation.range.to;
  const hidden = inSession && recitation.wordsHidden;
  const bookmark = useProgress().bookmarks.find((entry) => entry.ayah === `${surah}:${ayah}`);
  const info = surahInfo(surah);
  const toggleBookmark = () => (bookmark === undefined ? addBookmark(`${surah}:${ayah}`) : removeBookmark(bookmark.id));
  const recite = () => (recitation === undefined ? router.push(ayahReciteLink(surah, ayah, info?.ayahCount ?? ayah, false)) : recitation.onReciteFrom(ayah));
  const listenFromHere = () => (recitation === undefined ? router.push(`/recite/${surah}?from=${ayah}&to=${info?.ayahCount ?? ayah}&listen=1`) : recitation.onListenFrom(ayah));
  const recited = recitation !== undefined && recitation.surah.number === surah ? recitation.surah.ayahs[ayah - 1] : undefined;
  const session = recited === undefined || recitation === undefined ? undefined : pagePropsOf(recitation);
  // "Hide ayah numbers too" hides the ayah's number until its last word is said, as on the page
  const numberHidden = session !== undefined && recited !== undefined && inSession && numberWaits(recited, session);
  const busy = recitation?.busy === true;
  const number = ayahNumberLabel(settings.mushafStyle, surah, ayah);
  return (
    <View style={styles.row}>
      <View style={styles.rowHead}>
        {number !== null && (
          <View style={styles.number}>
            <Text style={[styles.numberText, numberHidden && styles.unseen]}>{number}</Text>
          </View>
        )}
        <View style={styles.spacer} />
        <IconButton icon={bookmark === undefined ? 'bookmark-outline' : 'bookmark'} label={t(bookmark === undefined ? 'reader.bookmarkLabel' : 'reader.unbookmarkLabel', { ayah })} onPress={toggleBookmark} />
        <IconButton icon="mic-outline" label={t('search.reciteFromLabel', { surah: info?.nameSimple ?? '', ayah })} onPress={recite} disabled={busy} />
        <IconButton icon="play-outline" label={t('reader.listenFromLabel', { surah: info?.nameSimple ?? '', ayah })} onPress={listenFromHere} disabled={busy} />
        <IconButton icon="ellipsis-horizontal" label={t('reader.moreLabel', { ayah })} onPress={() => onMore(row)} />
      </View>
      <View style={styles.ayahArea}>
        {recited === undefined || session === undefined ? (
          <AyahScript surah={surah} ayah={ayah} madaniPage={madaniPage} uthmaniText={text} size={size} onWordPress={onWordOpen} />
        ) : (
          <AyahWords ayah={recited} indoPak={recitation?.indoPak ?? settings.mushafStyle === 'indopak'} size={size} session={session} hideEnd={numberHidden} />
        )}
      </View>
      {!hidden && meaning.transliteration !== null && <Text style={[styles.transliteration, { fontSize: meaning.textSize - 1, lineHeight: (meaning.textSize - 1) * 1.45 }]}>{meaning.transliteration[ayahIndex(surah, ayah)] ?? ''}</Text>}
      {(!hidden || settings.translationsWhenHidden) && meaning.translations.map(({ info: shown, texts }) => (
        <TranslationText key={shown.id} info={shown} text={texts[ayahIndex(surah, ayah)] ?? ''} urduFont={meaning.urduFont} size={meaning.textSize} />
      ))}
      <View style={[styles.rule, { backgroundColor: colors.border }]} />
    </View>
  );
}

// What the page's words are drawn from, for a recited ayah: the recitation exactly as the page gets it
function pagePropsOf(recitation: ListRecitation): PageProps {
  return {
    page: 0,
    sessionSurah: recitation.surah.number,
    words: recitation.words,
    latestKey: recitation.latestKey,
    cursorKey: recitation.cursorKey,
    stuckLevel: recitation.stuckLevel,
    wordsHidden: recitation.wordsHidden,
    hideAyahNumbers: recitation.hideAyahNumbers,
    peekKeys: recitation.peekKeys,
    addedAfter: recitation.addedAfter,
    width: 0,
    onWordPress: recitation.onWordPress,
    tapAnyWord: true,
    buzz: recitation.buzz,
  };
}

// True while "Hide ayah numbers too" keeps the ayah's number hidden: words hidden and its last word not said yet
function numberWaits(ayah: AppAyah, session: PageProps): boolean {
  const last = ayah.words[ayah.words.length - 1];
  if (!session.wordsHidden || !session.hideAyahNumbers || last === undefined) return false;
  return session.words[last.key]?.mark === 'hidden';
}

// A row redraws only when something it shows changed: saying a word redraws that word's ayah, not every ayah in the
// list (owner, 2026-11-30: reciting Al-Baqarah lagged; the list warned it was slow to update)
const AyahRow = memo(AyahRowView, sameRow);

// True when a row would draw the same as before
function sameRow(before: AyahRowProps, after: AyahRowProps): boolean {
  if (before.row !== after.row || before.size !== after.size || before.meaning !== after.meaning || before.onMore !== after.onMore || before.onWordOpen !== after.onWordOpen) return false;
  return sameRecitation(before.recitation, after.recitation, after.row);
}

// True when the recitation paints this row's ayah the same: the session's settings, then each of the ayah's words
function sameRecitation(before: ListRecitation | undefined, after: ListRecitation | undefined, row: IndexRow): boolean {
  if (before === undefined || after === undefined) return before === after;
  if (!sameSession(before, after)) return false;
  const ayah = after.surah.number === row[0] ? after.surah.ayahs[row[1] - 1] : undefined;
  if (ayah === undefined) return true;
  return ayah.words.every((word) => sameWord(before, after, word.key));
}

// True when the parts of the recitation every row uses are unchanged
function sameSession(before: ListRecitation, after: ListRecitation): boolean {
  if (before.surah !== after.surah || before.indoPak !== after.indoPak || before.range.from !== after.range.from || before.range.to !== after.range.to) return false;
  if (before.wordsHidden !== after.wordsHidden || before.hideAyahNumbers !== after.hideAyahNumbers || before.busy !== after.busy) return false;
  return before.onWordPress === after.onWordPress && before.onListenFrom === after.onListenFrom && before.onReciteFrom === after.onReciteFrom;
}

// True when one word looks the same: its state (kept as the same object while it does not change), whether it is the
// latest said, the cursor (and the hint's step there), peeked at or buzzed, and the words added after it
function sameWord(before: ListRecitation, after: ListRecitation, key: string): boolean {
  if (before.words[key] !== after.words[key]) return false;
  if ((key === before.latestKey) !== (key === after.latestKey)) return false;
  if (hintAt(before, key) !== hintAt(after, key) || buzzAt(before, key) !== buzzAt(after, key)) return false;
  return before.peekKeys.includes(key) === after.peekKeys.includes(key) && (before.addedAfter[key] ?? 0) === (after.addedAfter[key] ?? 0);
}

// The hint ladder's step at a word (0 unless it is the cursor)
function hintAt(recitation: ListRecitation, key: string): number {
  return recitation.cursorKey === key ? recitation.stuckLevel : 0;
}

// How many times a word was buzzed (0 unless it is the one just buzzed)
function buzzAt(recitation: ListRecitation, key: string): number {
  return recitation.buzz?.key === key ? recitation.buzz.count : 0;
}

// An ayah's ⋯: Reading settings for it at once (text size, translations, qari), then Repeat this ayah (the qari recites
// it alone, again and again), Copy and Share (owner, 2026-11-29). The recite screen opens the repeat in its own place
// (replace), the reader over itself
export function AyahMenu({ row, onClose, replace = false }: { row: IndexRow; onClose: () => void; replace?: boolean }) {
  const [surah, ayah, , uthmaniText] = row;
  const text = ayahTextFor(useSettings().mushafStyle === 'indopak', surah, ayah, uthmaniText);
  const [copied, setCopied] = useState(false);
  const name = surahInfo(surah)?.nameSimple ?? '';
  const withPlace = `${text}\n\n${name} ${surah}:${ayah}`;
  const repeat = () => {
    onClose();
    const link = `/recite/${surah}?from=${ayah}&to=${ayah}&listen=1&repeat=1`;
    if (replace) router.replace(link);
    else router.push(link);
  };
  const copy = async () => {
    await Clipboard.setStringAsync(withPlace);
    setCopied(true);
  };
  const actions = (
    <>
      <MenuRow icon="repeat" label={t('reader.repeatAyah')} onPress={repeat} />
      <MenuRow icon={copied ? 'checkmark' : 'copy-outline'} label={t(copied ? 'reader.copied' : 'reader.copy')} onPress={() => void copy()} />
      <MenuRow icon="share-social-outline" label={t('reader.share')} onPress={() => void Share.share({ message: withPlace })} />
    </>
  );
  return <ReadingSettings surah={surah} ayah={ayah} title={`${name} ${surah}:${ayah}`} actions={actions} onClose={onClose} />;
}

// One choice in the ⋯ sheet: an icon and its words
function MenuRow({ icon, label, onPress }: { icon: 'repeat' | 'copy-outline' | 'checkmark' | 'share-social-outline'; label: string; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={colors.accent} />
      <Text style={styles.menuText}>{label}</Text>
    </Pressable>
  );
}

// The recitation from an ayah's mic: to the end of the surah, or with the words hidden that ayah alone, from memory.
// The microphone starts at once (one tap, not a second one on the next screen)
export function ayahReciteLink(surah: number, ayah: number, ayahCount: number, hidden: boolean): string {
  const to = hidden ? ayah : ayahCount;
  const query: string[] = [];
  if (ayah !== 1 || to !== ayahCount) query.push(`from=${ayah}`, `to=${to}`);
  if (hidden) query.push('hidden=1');
  query.push('start=1');
  return `/recite/${surah}?${query.join('&')}`;
}

// What goes under each ayah: the transliteration and the chosen translations on the phone, in the order chosen
export function useMeaning(): Meaning {
  const settings = useSettings();
  const transliteration = useTranslationTexts(settings.transliteration ? TRANSLITERATION_ID : null);
  const texts = useShownTexts(settings.translations.map((info) => info.id));
  const urduFont = useUrduFont(settings.translations.some((info) => info.language === 'urdu'));
  const translations = settings.translations.flatMap((info) => {
    const shown = texts.get(info.id);
    return shown === undefined ? [] : [{ info, texts: shown }];
  });
  const textSize = TRANSLATION_TEXT_SIZES[settings.translationTextSize] ?? 14;
  return useMemo(() => ({ transliteration, translations, urduFont, textSize }), [transliteration, texts, urduFont, settings.translations, textSize]);
}

// One translation of an ayah, then its translator in small letters (as quran.com shows them): right to left for Urdu,
// Arabic and the like (a little larger), Urdu in Nastaliq (larger again, with room above and below for its letters), all
// at the size chosen in Reading settings
export function TranslationText({ info, text, urduFont, size }: { info: ShownTranslation; text: string; urduFont: boolean; size: number }) {
  const styles = useStyles();
  const rtl = isRightToLeft(info.language);
  const nastaliq = info.language === 'urdu' && urduFont;
  const credit = info.author !== '' ? info.author : info.name;
  const fontSize = nastaliq ? size + 1 : rtl ? size + 1 : size;
  const lineHeight = Math.round(fontSize * (nastaliq ? 2.3 : rtl ? 1.75 : 1.5));
  return (
    <View style={styles.translationBlock}>
      <Text style={[styles.translation, rtl && styles.translationRtl, nastaliq && styles.translationUrdu, { fontSize, lineHeight, fontFamily: translationFamily(info.language, urduFont) }]}><TranslationBody text={text} language={info.language} fontSize={fontSize} /></Text>
      {credit !== '' && <Text style={[styles.credit, rtl && styles.creditRtl]}>— {credit}</Text>}
    </View>
  );
}

// A round icon button with a spoken label (faded, waiting, while the microphone is on)
function IconButton({ icon, label, onPress, disabled = false }: { icon: 'bookmark' | 'bookmark-outline' | 'mic-outline' | 'play-outline' | 'ellipsis-horizontal'; label: string; onPress: () => void; disabled?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={({ pressed }) => [styles.iconButton, disabled && styles.disabled, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}>
      <Ionicons name={icon} size={20} color={colors.accent} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  list: { paddingHorizontal: 16, paddingBottom: 32 },
  download: { paddingVertical: 24 },
  head: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  card: { alignSelf: 'stretch', alignItems: 'center', gap: 4, padding: 16, borderRadius: 20, borderWidth: 1, backgroundColor: colors.surface },
  cardName: { fontSize: 18, fontWeight: '700', color: colors.ink },
  cardDetail: { fontSize: 14, color: colors.textSecondary },
  bismillah: { fontFamily: QURAN_COMMON_FAMILY, fontSize: 38, lineHeight: 64 },
  bismillahIndoPak: { fontFamily: INDOPAK_FAMILY, fontSize: 26, lineHeight: 64, textAlign: 'center' },
  unseen: { opacity: 0 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 6 },
  menuText: { fontSize: 17, color: colors.ink },
  earlier: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.fill },
  earlierText: { fontSize: 14, fontWeight: '600', color: colors.accent },
  row: { gap: 10, paddingTop: 12 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  number: { minWidth: 34, height: 34, borderRadius: 17, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.accentSoft },
  numberText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  spacer: { flex: 1 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  rule: { height: StyleSheet.hairlineWidth, marginTop: 6 },
  transliteration: { fontFamily: LATIN_FAMILY, fontSize: 15, lineHeight: 22, fontStyle: 'italic', color: colors.textSecondary },
  translation: { fontSize: 16, lineHeight: 24, color: colors.ink },
  translationRtl: { fontSize: 18, lineHeight: 32, textAlign: 'right', writingDirection: 'rtl', overflow: 'visible' },
  // Nastaliq climbs and falls far from the line, so it needs about twice the line height, and its first letter reaches
  // past the right edge (the top of a ک, the madd of an آ), so it gets a little room at each side, more at the right.
  // The room must be drawn into: React Native's Text clips at its padding unless its overflow is visible (owner,
  // 2026-11-30: the ک and the madd cut off at the start of a line, whole in mid-line)
  translationUrdu: { paddingLeft: 6, paddingRight: 18, overflow: 'visible' },
  translationBlock: { gap: 2 },
  ayahArea: {},
  credit: { fontFamily: LATIN_FAMILY, fontSize: 13, color: colors.textSecondary },
  creditRtl: { textAlign: 'right' },
  steps: { flexDirection: 'row', gap: 10, marginTop: 24 },
  step: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 16, backgroundColor: colors.fill },
  stepNext: { backgroundColor: colors.accent },
  stepEmpty: { flex: 1 },
  stepText: { flex: 1, gap: 1 },
  stepTextNext: { alignItems: 'flex-end' },
  stepHint: { fontSize: 13, color: colors.textSecondary },
  stepName: { fontSize: 17, fontWeight: '700', color: colors.ink },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.7 },
}));
