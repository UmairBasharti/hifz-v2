// What the colours mean (UI_UX_SPEC §2.2): every way a word can look, with a real sample and one plain sentence, so a
// child or an older learner knows what the app is telling them. Opened from the session summary and from Settings.
// Each sample is drawn by the Mushaf page's own look (WordLook), so the guide and the page can never differ
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { lookOf, underlineOf, WordSigns } from '../components/WordLook';
import { UTHMANIC_FAMILY } from '../data/quran';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import type { WordView } from '../recitation/controller';
import { makeStyles, useColors } from '../theme';

const SAMPLE_WORD = 'ٱلْحَمْدُ';

// One row: the word's state on the page, and what it means
type Row = { key: string; meaning: PlainKey; state: WordView | undefined; isLatest?: boolean; added?: boolean };

// A recited word's state with the given changes
function recited(change: Partial<WordView>): WordView {
  return { mark: 'revealed', verdict: 'clean', corrected: false, findings: [], revealedParts: [1], partCount: 1, peeked: false, redAt: [], ...change };
}

// The four marks first (O2: green, red, amber, grey), then the other ways a word can look
const ROWS: Row[] = [
  { key: 'latest', meaning: 'colours.latest', state: recited({}), isLatest: true },
  { key: 'red', meaning: 'colours.red', state: recited({ verdict: 'red' }) },
  { key: 'amber', meaning: 'colours.amber', state: recited({ verdict: 'amber' }) },
  { key: 'unclear', meaning: 'colours.unclear', state: recited({ verdict: 'unclear' }) },
  { key: 'skipped', meaning: 'colours.skipped', state: recited({ mark: 'skipped', verdict: null }) },
  { key: 'added', meaning: 'colours.added', state: recited({}), added: true },
  { key: 'fine', meaning: 'colours.fine', state: recited({}) },
  { key: 'unread', meaning: 'colours.unread', state: undefined },
  { key: 'hinted', meaning: 'colours.hinted', state: recited({ mark: 'hinted' }) },
  { key: 'fixed', meaning: 'colours.fixed', state: recited({ corrected: true }) },
];

// The screen
export default function ColoursScreen() {
  const styles = useStyles();
  const colors = useColors();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.intro}>{t('colours.intro')}</Text>
      {ROWS.map((row) => {
        const look = lookOf(colors, row.state, row.isLatest === true, false, false);
        return (
          <View key={row.key} style={styles.row}>
            <View style={styles.sampleBox}>
              <View style={styles.sampleWord}>
                <View style={underlineOf(look)}>
                  <Text style={[styles.sample, { color: look.color }]}>{SAMPLE_WORD}</Text>
                </View>
                <WordSigns look={look} added={row.added === true} size={28} />
              </View>
            </View>
            <Text style={styles.meaning}>{t(row.meaning)}</Text>
          </View>
        );
      })}
      <Text style={styles.footer}>{t('common.feedbackCanBeWrong')}</Text>
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 20, paddingBottom: 40, gap: 4 },
  intro: { fontSize: 16, lineHeight: 23, color: colors.ink, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  // The word centred in a fixed width, and its marks drawn against the word itself, as on the page
  sampleBox: { width: 104, alignItems: 'center', justifyContent: 'center' },
  sampleWord: { paddingBottom: 8 },
  sample: { fontFamily: UTHMANIC_FAMILY, fontSize: 28, lineHeight: 56 },
  meaning: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.ink },
  footer: { fontSize: 13, color: colors.textSecondary, marginTop: 16 },
}));
