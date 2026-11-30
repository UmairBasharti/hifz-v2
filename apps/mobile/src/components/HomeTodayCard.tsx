// Home's one card for today (owner, 2026-11-30: Home "feels too cluttered"; one calm screen with one main action): the
// ring of today's minutes towards the daily goal on the left; on the right "Today's plan" (opens Progress, where the
// whole plan is listed) over the parts of today's plan, one page each, swiped or picked with the dots under them (owner:
// "swipe option to see between 1 and 2"). Each page says what the part is in plain words (owner: "I don't know what
// sabqi means") and has one button, Start. A part done leaves the pages, and once the whole plan is done the card is
// gone for the day (owner: "today's plan when completed should be removed for that day"; Progress keeps the full list).
// With the daily goal off the card asks for one with a single button
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { t } from '../i18n';
import { prefersReducedMotion } from '../motion';
import { localDay, minutesOn } from '../progress/progress-model';
import { useProgress } from '../progress/store';
import { PART_WORDS, partLink, partPlace, planFor, planParts } from '../progress/today-plan';
import type { PlanPart } from '../progress/tutor';
import { useSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';
import { GoalRing } from './GoalRing';

const RING_SIZE = 88;
const RING_DOTS = 24;
const RING_DOT = 7;

// The card: the ring, and beside it the plan's title over its parts (or what to do instead)
export function HomeTodayCard({ onSetGoal }: { onSetGoal: () => void }) {
  const styles = useStyles();
  const progress = useProgress();
  const settings = useSettings();
  const plan = useMemo(() => planFor(progress, settings), [progress, settings]);
  const goal = settings.dailyGoalMinutes;
  const minutes = minutesOn(progress.sessions, localDay(Date.now()));
  const parts = planParts(plan);
  const done = parts.filter((part) => part.done).length;
  const share = goal > 0 ? Math.min(1, minutes / goal) : minutes > 0 ? 1 : 0;
  if (goal > 0 && parts.length > 0 && done === parts.length) return null;
  return (
    <View style={styles.card}>
      <GoalRing share={share} size={RING_SIZE} dots={RING_DOTS} dot={RING_DOT} label={goal > 0 ? t('home.minutesLabel', { minutes, goal }) : t('home.minutesTodayLabel', { minutes })}>
        <Text style={styles.ringNumber}>{minutes}</Text>
        <Text style={styles.ringUnit}>{goal > 0 ? t('progress.ofGoal', { goal }) : t('progress.minutesToday')}</Text>
      </GoalRing>
      <View style={styles.side}>
        <PlanTitle done={done} count={parts.length} />
        <CardBody goalSet={goal > 0} parts={parts} done={done} onSetGoal={onSetGoal} />
      </View>
    </View>
  );
}

// "Today's plan" with an arrow: opens Progress and the whole plan
function PlanTitle({ done, count }: { done: number; count: number }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={() => router.push('/progress')} style={({ pressed }) => [styles.title, pressed && styles.pressed]} hitSlop={8} accessibilityRole="button" accessibilityLabel={count > 0 ? t('home.planLabel', { done, count }) : t('tutor.today')}>
      <Text style={styles.titleText} numberOfLines={1}>{t('tutor.today')}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

type BodyProps = { goalSet: boolean; parts: PlanPart[]; done: number; onSetGoal: () => void };

// Under the title: Set a daily goal when there is none, else the parts, else the whole goal memorised
function CardBody({ goalSet, parts, done, onSetGoal }: BodyProps) {
  const styles = useStyles();
  const colors = useColors();
  if (!goalSet) {
    return (
      <>
        <Text style={styles.detail}>{t('home.goalHint')}</Text>
        <MainButton icon="time-outline" label={t('home.setGoal')} onPress={onSetGoal} />
      </>
    );
  }
  if (parts.length > 0) return <PartsPager parts={parts.filter((part) => !part.done)} done={done} count={parts.length} />;
  return (
    <View style={styles.doneLine}>
      <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
      <Text style={styles.doneText}>{t('home.goalMemorised')}</Text>
    </View>
  );
}

// The parts still to do, one page each, swiped sideways (back to the first when one is done), with the dots and how
// many of the day's parts are done under them
function PartsPager({ parts, done, count }: { parts: PlanPart[]; done: number; count: number }) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const list = useRef<FlatList<PlanPart>>(null);
  useEffect(() => {
    if (width === 0) return;
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setPage(0);
  }, [parts.length, width]);
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width)));
  const goTo = (index: number) => {
    list.current?.scrollToOffset({ offset: index * width, animated: !prefersReducedMotion() });
    setPage(index);
  };
  return (
    <View onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
      {width > 0 && (
        <FlatList
          ref={list}
          data={parts}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(part) => `${part.kind}:${part.surah}:${part.fromAyah}`}
          getItemLayout={(_data, index) => ({ length: width, offset: width * index, index })}
          onMomentumScrollEnd={settle}
          renderItem={({ item }) => <PartPage part={item} width={width} />}
        />
      )}
      <PagerFoot parts={parts} page={page} done={done} count={count} onDot={goTo} />
    </View>
  );
}

// One part: its kind in plain words (and the hifz word), where it is, what it is, and Start
function PartPage({ part, width }: { part: PlanPart; width: number }) {
  const styles = useStyles();
  const kind = PART_WORDS[part.kind];
  const place = partPlace(part);
  return (
    <View style={[styles.page, { width }]}>
      <View>
        <Text style={styles.kind} numberOfLines={1}>{t(kind.plain)} <Text style={styles.kindTerm}>· {t(kind.term)}</Text></Text>
        <Text style={styles.place} numberOfLines={1}>{place}</Text>
        <Text style={styles.note} numberOfLines={2}>{t(kind.note)}</Text>
      </View>
      <MainButton icon="mic" label={t('home.start')} accessibilityLabel={t('home.startLabel', { kind: t(kind.plain), place })} onPress={() => router.push(partLink(part))} />
    </View>
  );
}

type FootProps = { parts: PlanPart[]; page: number; done: number; count: number; onDot: (index: number) => void };

// A dot per part still to do (the one shown filled; each a button, for those who do not swipe) and "1 of 2 done" for
// the whole day
function PagerFoot({ parts, page, done, count, onDot }: FootProps) {
  const styles = useStyles();
  return (
    <View style={styles.foot}>
      {parts.length > 1 && (
        <View style={styles.dots}>
          {parts.map((part, index) => (
            <Pressable key={`${part.kind}:${part.surah}:${part.fromAyah}`} onPress={() => onDot(index)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('home.partPageLabel', { number: index + 1, count: parts.length, kind: t(PART_WORDS[part.kind].plain), place: partPlace(part) })}>
              <View style={[styles.dot, index === page && styles.dotShown]} />
            </Pressable>
          ))}
        </View>
      )}
      <Text style={styles.footText} numberOfLines={1}>{t('home.planDoneCount', { done, count })}</Text>
    </View>
  );
}

type MainButtonProps = { icon: 'mic' | 'time-outline'; label: string; accessibilityLabel?: string; onPress: () => void };

// The card's big button: an icon and a word
function MainButton({ icon, label, accessibilityLabel, onPress }: MainButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}>
      <Ionicons name={icon} size={22} color={colors.onAccent} />
      <Text style={styles.buttonText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const DOT = 8;

const useStyles = makeStyles((colors) => StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 14, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  ringNumber: { fontSize: 26, fontWeight: '800', color: colors.ink, lineHeight: 30 },
  ringUnit: { fontSize: 11, color: colors.textSecondary },
  side: { flex: 1, gap: 6 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  titleText: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.ink },
  page: { gap: 8 },
  kind: { fontSize: 13, fontWeight: '700', color: colors.accent },
  kindTerm: { fontWeight: '400', color: colors.textSecondary },
  place: { fontSize: 19, fontWeight: '700', color: colors.ink },
  note: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  detail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 23, backgroundColor: colors.accent },
  buttonText: { fontSize: 17, fontWeight: '700', color: colors.onAccent },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: colors.border },
  dotShown: { width: DOT * 2.25, backgroundColor: colors.accent },
  footText: { flex: 1, fontSize: 13, color: colors.textSecondary, textAlign: 'right' },
  doneLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  doneText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.accent },
  pressed: { opacity: 0.8 },
}));
