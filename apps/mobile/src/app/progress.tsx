// Progress (MASTER_PLAN 4.9, E1–E3, O10), opened from Home; redesigned 2026-11-29 (owner: "re-design and re-think the
// whole progress"). Few words, the most useful first, so a child or a grandparent sees it at once. On top, today: a ring
// filling towards the daily goal with the minutes in its middle, the days in a row and this week's seven days. Then what
// to recite today, as hifz is taught (new lesson / sabaq, recent / sabqi, old revision / manzil), each one big tap to
// recite with the words hidden. Then the whole Quran as 114 squares with how many are recited, the words that slip most,
// and the last four weeks. The goal and the reminder are two rows at the end, each opening a sheet (the reminder's time
// is typed there, above the keyboard). Never guilt: a missed day is simply an empty circle
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { EmptyState } from '../components/EmptyState';
import { GoalRing } from '../components/GoalRing';
import { GoalSheet, goalText, ReminderSheet, reminderText } from '../components/PracticeSheets';
import { TodayPlanCard } from '../components/TodayPlanCard';
import { allSurahs, surahInfo, UTHMANIC_FAMILY } from '../data/quran';
import { appSearchData } from '../data/search-data';
import { t, tn } from '../i18n';
import { currentStreak, localDay, longestStreak, minutesOn, recentDays, surahStatuses, wordsToPractise } from '../progress/progress-model';
import { useProgress } from '../progress/store';
import { partLink, partPlace, planFor, tutorShape } from '../progress/today-plan';
import { DAILY_PACES, daysAtPace, goalProgress, MEMORISE_GOALS, nextPart, REVISION_STYLES } from '../progress/tutor';
import type { DailyPace, MemoriseGoal, RevisionStyle } from '../progress/tutor';
import type { PlainKey } from '../i18n';
import { updateSettings, useSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
const CALENDAR_DAYS = 28;
const WORDS_SHOWN = 5;
const RING_SIZE = 132;
const RING_DOTS = 32;
const RING_DOT = 9;

// The screen, and the goal and reminder sheets over it. Before the first recitation it opens with a welcome and one
// Start, and leaves out the cards that would all be empty (G5)
export default function ProgressScreen() {
  const styles = useStyles();
  const [sheet, setSheet] = useState<'goal' | 'reminder' | 'tutor' | null>(null);
  const firstTime = useProgress().sessions.length === 0;
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {firstTime && <FirstTimeCard />}
        <TodayCard onGoal={() => setSheet('goal')} onReminder={() => setSheet('reminder')} />
        {!firstTime && <TodayPlanCard />}
        <GoalCard onChange={() => setSheet('tutor')} />
        {!firstTime && <QuranCard />}
        {!firstTime && <WordsCard />}
        {!firstTime && <FourWeeksCard />}
      </ScrollView>
      {sheet === 'goal' && <GoalSheet onClose={() => setSheet(null)} />}
      {sheet === 'reminder' && <ReminderSheet onClose={() => setSheet(null)} />}
      {sheet === 'tutor' && <TutorSheet onClose={() => setSheet(null)} />}
    </View>
  );
}

// Before the first recitation: progress grows here, and one Start for today's new lesson
function FirstTimeCard() {
  const styles = useStyles();
  const progress = useProgress();
  const settings = useSettings();
  const next = useMemo(() => nextPart(planFor(progress, settings)), [progress, settings]);
  return (
    <View style={styles.card}>
      <EmptyState
        icon="leaf-outline"
        text={next === null ? t('progress.firstTime') : t('progress.firstTimeLesson', { place: partPlace(next) })}
        {...(next === null ? {} : { button: { label: t('home.start'), icon: 'mic' as const, onPress: () => router.push(partLink(next)) } })}
      />
    </View>
  );
}

// A titled card
function Card({ icon, title, right, children }: { icon: IconName; title: string; right?: string; children: ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Ionicons name={icon} size={20} color={colors.accent} />
        <Text style={styles.cardTitle} accessibilityRole="header">{title}</Text>
        {right !== undefined && <Text style={styles.cardRight}>{right}</Text>}
      </View>
      {children}
    </View>
  );
}

// Today: the ring of minutes towards the goal, the days in a row, this week's days, one encouraging line, and the daily
// goal and reminder as two buttons right under them (owner, 2026-11-29: they were at the foot of the screen, hard to find)
function TodayCard({ onGoal, onReminder }: { onGoal: () => void; onReminder: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const { days, sessions } = useProgress();
  const settings = useSettings();
  const goal = settings.dailyGoalMinutes;
  const today = localDay(Date.now());
  const minutes = minutesOn(sessions, today);
  const streak = currentStreak(days, today);
  const share = goal > 0 ? Math.min(1, minutes / goal) : minutes > 0 ? 1 : 0;
  const line = goal > 0 && minutes >= goal ? t('progress.goalMet') : goal > 0 ? tn('progress.minutesLeft', goal - minutes) : '';
  return (
    <View style={styles.card}>
      <View style={styles.todayRow}>
        <GoalRing share={share} size={RING_SIZE} dots={RING_DOTS} dot={RING_DOT}>
          <Text style={styles.ringNumber}>{minutes}</Text>
          <Text style={styles.ringUnit}>{goal > 0 ? t('progress.ofGoal', { goal }) : t('progress.minutesToday')}</Text>
        </GoalRing>
        <View style={styles.todaySide}>
          <View style={styles.streakLine}>
            <Ionicons name={streak > 0 ? 'leaf' : 'leaf-outline'} size={30} color={streak > 0 ? colors.accent : colors.border} />
            <Text style={styles.streakNumber}>{tn('progress.days', streak)}</Text>
          </View>
          <Text style={styles.detail}>{t('progress.inARow')}</Text>
          <WeekStrip days={days} today={today} />
        </View>
      </View>
      {line !== '' && <Text style={[styles.todayLine, minutes >= goal && { color: colors.accent }]}>{line}</Text>}
      <View style={styles.practiceButtons}>
        <PracticeButton icon="time-outline" label={t('progress.goalButton', { value: goalText(goal) })} onPress={onGoal} />
        <PracticeButton icon="notifications-outline" label={t('progress.reminderButton', { value: reminderText(settings.reminders, settings.reminderHour, settings.reminderMinute) })} onPress={onReminder} />
      </View>
    </View>
  );
}

// One of the two buttons under today's ring: an icon and what is chosen
function PracticeButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.practiceButton, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={colors.accent} />
      <Text style={styles.practiceButtonText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

// The last seven days, today last: each day's first letter over a circle, filled for a day recited, today ringed
function WeekStrip({ days, today }: { days: readonly string[]; today: string }) {
  const styles = useStyles();
  const colors = useColors();
  const week = recentDays(days, today, 7);
  return (
    <View style={styles.week}>
      {week.map((entry) => (
        <View key={entry.day} style={styles.weekDay}>
          <Text style={[styles.weekLetter, entry.day === today && { color: colors.ink, fontWeight: '700' }]}>{weekdayLetter(entry.day)}</Text>
          <View style={[styles.weekCircle, { backgroundColor: entry.practised ? colors.accent : colors.fill }, entry.day === today && { borderWidth: 2, borderColor: colors.ink }]}>
            {entry.practised && <Ionicons name="checkmark" size={14} color={colors.onAccent} />}
          </View>
        </View>
      ))}
    </View>
  );
}

// A day's first letter in the phone's language ("2026-11-29" → "S")
function weekdayLetter(day: string): string {
  const [year = 2000, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString([], { weekday: 'narrow' });
}

// The goal: what is being memorised, at what pace and how it is revised, how much is memorised (and how well), and the
// time left at the pace; Change goal opens the sheet of the goals huffaz follow
function GoalCard({ onChange }: { onChange: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const progress = useProgress();
  const settings = useSettings();
  const stats = useMemo(() => goalProgress(settings.tutorGoal, settings.tutorPace, progress.memory, tutorShape()), [settings.tutorGoal, settings.tutorPace, progress.memory]);
  return (
    <Card icon="flag-outline" title={t('tutor.goal')}>
      <Text style={styles.bigLine}>{t(GOAL_WORDS[settings.tutorGoal].name)}</Text>
      <Text style={styles.detail}>{t('tutor.goalLine', { pace: t(PACE_WORDS[settings.tutorPace]), revision: t(REVISION_WORDS[settings.tutorRevision].name) })}</Text>
      <Text style={styles.memorised}>{t('tutor.memorised', { count: stats.memorised, total: stats.total })}</Text>
      <View style={styles.track}>
        <View style={[styles.trackFill, { width: `${Math.round((stats.memorised / Math.max(1, stats.total)) * 100)}%`, backgroundColor: colors.accent }]} />
      </View>
      <Text style={styles.detail}>{`${t('tutor.strength', { strong: stats.strong, mastered: stats.mastered })} · ${finishWords(stats.daysLeft)}`}</Text>
      <Pressable onPress={onChange} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.secondaryText}>{t('tutor.change')}</Text>
      </Pressable>
    </Card>
  );
}

// The time left to memorise the goal in a few words: days, months or years
function finishWords(daysLeft: number): string {
  if (daysLeft <= 0) return t('tutor.finished');
  if (daysLeft < 60) return tn('tutor.finishDays', daysLeft);
  if (daysLeft < 730) return tn('tutor.finishMonths', Math.round(daysLeft / 30));
  return tn('tutor.finishYears', Math.round(daysLeft / 365));
}

// The words for each goal, pace and revision style
const GOAL_WORDS: Record<MemoriseGoal, { name: PlainKey; note: PlainKey }> = {
  juzAmma: { name: 'tutor.goalJuzAmma', note: 'tutor.goalJuzAmmaNote' },
  sunnah: { name: 'tutor.goalSunnah', note: 'tutor.goalSunnahNote' },
  quran: { name: 'tutor.goalQuran', note: 'tutor.goalQuranNote' },
};
const PACE_WORDS: Record<DailyPace, PlainKey> = { ayahs3: 'tutor.paceAyahs3', ayahs5: 'tutor.paceAyahs5', halfPage: 'tutor.paceHalfPage', page: 'tutor.pacePage', twoPages: 'tutor.paceTwoPages' };
const REVISION_WORDS: Record<RevisionStyle, { name: PlainKey; note: PlainKey }> = {
  smart: { name: 'tutor.revisionSmart', note: 'tutor.revisionSmartNote' },
  sevenDays: { name: 'tutor.revisionSevenDays', note: 'tutor.revisionSevenDaysNote' },
  juzADay: { name: 'tutor.revisionJuz', note: 'tutor.revisionJuzNote' },
};

// The goals huffaz follow: what to memorise, the daily new lesson (with the time it would take), and how to revise
function TutorSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const settings = useSettings();
  const memory = useProgress().memory;
  const stats = goalProgress(settings.tutorGoal, settings.tutorPace, memory, tutorShape());
  return (
    <BottomSheet label={t('tutor.goal')} onClose={onClose}>
      <Text style={styles.sheetTitle}>{t('tutor.memoriseTitle')}</Text>
      {MEMORISE_GOALS.map((goal) => (
        <OptionRow key={goal} title={t(GOAL_WORDS[goal].name)} note={t(GOAL_WORDS[goal].note)} chosen={goal === settings.tutorGoal} onPress={() => updateSettings({ tutorGoal: goal })} />
      ))}
      <Text style={[styles.sheetTitle, styles.sheetSection]}>{t('tutor.paceTitle')}</Text>
      <View style={styles.chips}>
        {DAILY_PACES.map((pace) => (
          <Chip key={pace} label={t(PACE_WORDS[pace])} chosen={pace === settings.tutorPace} onPress={() => updateSettings({ tutorPace: pace })} />
        ))}
      </View>
      <Text style={styles.detail}>{t('tutor.atPace', { finish: finishWords(daysAtPace(stats.total - stats.memorised, settings.tutorPace)) })}</Text>
      <Text style={[styles.sheetTitle, styles.sheetSection]}>{t('tutor.revisionTitle')}</Text>
      {REVISION_STYLES.map((style) => (
        <OptionRow key={style} title={t(REVISION_WORDS[style].name)} note={t(REVISION_WORDS[style].note)} chosen={style === settings.tutorRevision} onPress={() => updateSettings({ tutorRevision: style })} />
      ))}
      <DoneButton onPress={onClose} />
    </BottomSheet>
  );
}

// One choice with its explanation, ticked when chosen
function OptionRow({ title, note, chosen, onPress }: { title: string; note: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.option, chosen && { borderColor: colors.accent }, pressed && styles.pressed]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
      <View style={styles.optionText}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.detail}>{note}</Text>
      </View>
      <Ionicons name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={chosen ? colors.accent : colors.border} />
    </Pressable>
  );
}

// The whole Quran: how many surahs are recited, a bar, and the 114 squares coloured by how each went last; tap one to
// open it
function QuranCard() {
  const styles = useStyles();
  const colors = useColors();
  const sessions = useProgress().sessions;
  const statuses = useMemo(() => surahStatuses(sessions), [sessions]);
  const clean = [...statuses.values()].filter((status) => status === 'clean').length;
  const slips = statuses.size - clean;
  const [mapWidth, setMapWidth] = useState(0);
  const side = mapWidth > 0 ? Math.floor((mapWidth - (MAP_COLUMNS - 1) * MAP_GAP) / MAP_COLUMNS) : SQUARE;
  return (
    <Card icon="book-outline" title={t('progress.yourQuran')}>
      <Text style={styles.bigLine}>{t('progress.surahsRecited', { count: statuses.size })}</Text>
      <View style={styles.track}>
        <View style={[styles.trackFill, { width: `${Math.round((statuses.size / 114) * 100)}%`, backgroundColor: colors.accent }]} />
      </View>
      <View style={styles.map} onLayout={(event) => setMapWidth(event.nativeEvent.layout.width)}>
        {allSurahs().map((surah) => {
          const status = statuses.get(surah.number);
          const background = status === 'clean' ? colors.accent : status === 'slips' ? colors.khafi : colors.fill;
          return (
            <Pressable key={surah.number} onPress={() => router.push(`/recite/${surah.number}`)} style={[styles.square, { width: side, height: side, backgroundColor: background }]} accessibilityRole="button" accessibilityLabel={t(status === 'clean' ? 'progress.squareClean' : status === 'slips' ? 'progress.squareSlips' : 'progress.squareNew', { surah: surah.nameSimple })}>
              <Text style={[styles.squareNumber, { color: status === undefined ? colors.textSecondary : colors.onAccent }]}>{surah.number}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        <Legend colour={colors.accent} label={t('progress.legendClean')} count={clean} />
        <Legend colour={colors.khafi} label={t('progress.legendSlips')} count={slips} />
        <Legend colour={colors.fill} label={t('progress.legendNew')} count={114 - statuses.size} />
      </View>
    </Card>
  );
}

// One key of the map's colours, with how many surahs it has
function Legend({ colour, label, count }: { colour: string; label: string; count: number }) {
  const styles = useStyles();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, { backgroundColor: colour }]} />
      <Text style={styles.detail}>{`${label} · ${count}`}</Text>
    </View>
  );
}

// The words marked red most often, each written large with a mic to practise its ayah with the words hidden; with none,
// a line saying so
function WordsCard() {
  const words = useProgress().words;
  const list = useMemo(() => wordsToPractise(words, WORDS_SHOWN), [words]);
  return (
    <Card icon="alert-circle-outline" title={t('progress.wordsToPractise')}>
      {list.length === 0 && <EmptyState small icon="checkmark-circle-outline" text={t('progress.wordsNone')} />}
      {list.map((entry) => (
        <WordRow key={entry.key} wordKey={entry.key} red={entry.red} />
      ))}
    </Card>
  );
}

// One word to practise: how many times it was marked, where it is, the word itself, and a mic
function WordRow({ wordKey, red }: { wordKey: string; red: number }) {
  const styles = useStyles();
  const colors = useColors();
  const [surah = 1, ayah = 1, word = 1] = wordKey.split(':').map(Number);
  const row = appSearchData('madani').rows().find((candidate) => candidate[0] === surah && candidate[1] === ayah);
  const text = row?.[3].split(' ')[word - 1] ?? '';
  const name = surahInfo(surah)?.nameSimple ?? '';
  return (
    <Pressable onPress={() => router.push(`/recite/${surah}?from=${ayah}&to=${ayah}&hidden=1`)} style={({ pressed }) => [styles.wordRow, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('progress.wordLabel', { surah: name, ayah, count: red })}>
      <View style={[styles.redBadge, { backgroundColor: colors.jali }]}>
        <Text style={styles.redCount}>{red}</Text>
      </View>
      <Text style={styles.detail}>{t('search.ayahPlace', { surah: name, ayah })}</Text>
      <Text allowFontScaling={false} style={styles.wordText} numberOfLines={1}>{text}</Text>
      <View style={styles.smallMic}>
        <Ionicons name="mic" size={18} color={colors.accent} />
      </View>
    </Pressable>
  );
}

// The last four weeks, a week to a row under the days' first letters, and the longest run
function FourWeeksCard() {
  const styles = useStyles();
  const colors = useColors();
  const days = useProgress().days;
  const today = localDay(Date.now());
  const calendar = recentDays(days, today, CALENDAR_DAYS);
  return (
    <Card icon="calendar-outline" title={t('progress.lastFourWeeks')} right={t('progress.longest', { count: longestStreak(days) })}>
      <View style={styles.calendarHead}>
        {calendar.slice(0, 7).map((entry) => (
          <Text key={entry.day} style={styles.calendarLetter}>{weekdayLetter(entry.day)}</Text>
        ))}
      </View>
      <View style={styles.calendar} accessible accessibilityLabel={t('progress.calendarLabel', { count: calendar.filter((entry) => entry.practised).length })}>
        {weeksOf(calendar).map((week) => (
          <View key={week[0]?.day ?? 0} style={styles.calendarWeek}>
            {week.map((entry) => (
              <View key={entry.day} style={[styles.calendarDay, { backgroundColor: entry.practised ? colors.accent : colors.fill }, entry.day === today && styles.calendarToday]} />
            ))}
          </View>
        ))}
      </View>
    </Card>
  );
}

// The days split into weeks of seven, a row each (squares sized by percentages in one wrapping row were drawn as thin
// bars on the phone)
function weeksOf<Day>(days: Day[]): Day[][] {
  const weeks: Day[][] = [];
  for (let start = 0; start < days.length; start += 7) weeks.push(days.slice(start, start + 7));
  return weeks;
}

// The big Done at the foot of a sheet
function DoneButton({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.primary, styles.done, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.primaryText}>{t('readSettings.done')}</Text>
    </Pressable>
  );
}

// A small choice pill
function Chip({ label, chosen, onPress }: { label: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, chosen && styles.chipChosen]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
      <Text style={[styles.chipText, chosen && styles.chipTextChosen]}>{label}</Text>
    </Pressable>
  );
}

const SQUARE = 34;
const MAP_COLUMNS = 8;
const MAP_GAP = 5;

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  card: { borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.ink },
  cardRight: { fontSize: 14, color: colors.textSecondary },
  detail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  ringNumber: { fontSize: 40, fontWeight: '800', color: colors.ink, lineHeight: 46 },
  ringUnit: { fontSize: 13, color: colors.textSecondary },
  todaySide: { flex: 1, gap: 2 },
  streakLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  streakNumber: { fontSize: 24, fontWeight: '800', color: colors.ink },
  week: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  weekDay: { alignItems: 'center', gap: 4 },
  weekLetter: { fontSize: 12, color: colors.textSecondary },
  weekCircle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  todayLine: { fontSize: 15, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  primary: { alignItems: 'center', paddingVertical: 14, borderRadius: 26, backgroundColor: colors.accent },
  primaryText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  done: { marginTop: 14 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.fill },
  planRowDone: { opacity: 0.75 },
  memorised: { fontSize: 16, fontWeight: '700', color: colors.ink },
  secondary: { alignItems: 'center', paddingVertical: 12, borderRadius: 24, backgroundColor: colors.fill },
  secondaryText: { fontSize: 16, fontWeight: '700', color: colors.accent },
  sheetSection: { marginTop: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 10, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border },
  optionText: { flex: 1, gap: 2 },
  optionTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  planText: { flex: 1, gap: 2 },
  kind: { fontSize: 14, fontWeight: '700', color: colors.accent },
  kindTerm: { fontWeight: '400', color: colors.textSecondary },
  planName: { fontSize: 18, fontWeight: '700', color: colors.ink },
  planMic: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  bigLine: { fontSize: 18, fontWeight: '700', color: colors.ink },
  track: { height: 10, borderRadius: 5, backgroundColor: colors.fill, overflow: 'hidden' },
  trackFill: { height: 10, borderRadius: 5 },
  map: { flexDirection: 'row', flexWrap: 'wrap', gap: MAP_GAP },
  square: { width: SQUARE, height: SQUARE, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  squareNumber: { fontSize: 12, fontWeight: '600' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendSwatch: { width: 14, height: 14, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  wordRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  redBadge: { minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  redCount: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  wordText: { flex: 1, fontFamily: UTHMANIC_FAMILY, fontSize: 28, lineHeight: 50, color: colors.ink, textAlign: 'right', writingDirection: 'rtl' },
  smallMic: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  calendarHead: { flexDirection: 'row', gap: 8 },
  calendarLetter: { flex: 1, textAlign: 'center', fontSize: 12, color: colors.textSecondary },
  // Seven squares to a row, so each row is a week
  calendar: { gap: 8 },
  calendarWeek: { flexDirection: 'row', gap: 8 },
  calendarDay: { flex: 1, aspectRatio: 1, borderRadius: 8 },
  calendarToday: { borderWidth: 2, borderColor: colors.ink },
  practiceButtons: { flexDirection: 'row', gap: 10 },
  practiceButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 22, backgroundColor: colors.fill },
  practiceButtonText: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: colors.ink },
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.ink, marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: colors.fill },
  chipChosen: { backgroundColor: colors.accent },
  chipText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  chipTextChosen: { color: colors.onAccent },
  pressed: { opacity: 0.8 },
}));
