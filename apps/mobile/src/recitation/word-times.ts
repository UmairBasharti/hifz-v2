// Every word of an ayah gets a time in the qari's audio, even when quran.com's timings leave words out. Abdul Basit's
// 1:4 has one entry, its third word for the whole ayah, so مٰلِكِ and يَوْمِ were never lit and the green word sat on
// الدِّيْنِ for the whole ayah (owner, 2026-11-30). A run of words without a time shares the span from the word before
// it to the end of the next timed word (the span that swallowed them), or to the ayah's end when no timed word follows,
// each word taking a part as long as its letters. Words that have their own times keep them.

// A word's place in its ayah (1, 2, …) and how long it is to say, roughly (its letters)
export type AyahWordWeight = { position: number; weight: number };

// A word's time from the start of the ayah's audio
export type WordTime = { position: number; start: number; end: number };

// Each word of the ayah in order with its time: the qari's own where he has one, a shared part of the gap otherwise.
// segments are quran.com's [index, word position, start ms, end ms]; endMs is where the ayah's last word ends
export function wordTimesForAyah(words: AyahWordWeight[], segments: number[][], endMs: number): WordTime[] {
  const timed = timedPositions(segments);
  const result: WordTime[] = [];
  let index = 0;
  while (index < words.length) {
    const word = words[index] as AyahWordWeight;
    const own = timed.get(word.position);
    if (own !== undefined) {
      result.push({ position: word.position, start: own.start, end: own.end });
      index += 1;
      continue;
    }
    index = shareGap(words, index, timed, result, endMs);
  }
  return result;
}

// The qari's own times by word position (the first entry when a word has several), dropping broken entries
function timedPositions(segments: number[][]): Map<number, { start: number; end: number }> {
  const timed = new Map<number, { start: number; end: number }>();
  for (const segment of segments) {
    if (segment.length < 4) continue;
    const position = segment[1] ?? 0;
    const start = segment[2] ?? 0;
    const end = segment[3] ?? 0;
    if (end <= start || timed.has(position)) continue;
    timed.set(position, { start, end });
  }
  return timed;
}

// Shares a gap among the run of untimed words starting at runStart (and the timed word after it, whose span swallowed
// them), adds their times to result, and returns the index of the first word after the ones it timed
function shareGap(words: AyahWordWeight[], runStart: number, timed: Map<number, { start: number; end: number }>, result: WordTime[], endMs: number): number {
  let runEnd = runStart;
  while (runEnd < words.length && !timed.has((words[runEnd] as AyahWordWeight).position)) runEnd += 1;
  const next = runEnd < words.length ? timed.get((words[runEnd] as AyahWordWeight).position) : undefined;
  const sharing = words.slice(runStart, next === undefined ? runEnd : runEnd + 1);
  const from = result.length > 0 ? (result[result.length - 1] as WordTime).end : 0;
  const to = Math.max(from, next?.end ?? endMs);
  splitSpan(sharing, from, to, result);
  return runStart + sharing.length;
}

// Splits from..to among words, each a part as long as its weight, and adds them to result in order
function splitSpan(words: AyahWordWeight[], from: number, to: number, result: WordTime[]): void {
  const total = words.reduce((sum, word) => sum + Math.max(1, word.weight), 0);
  let start = from;
  for (const word of words) {
    const end = start + ((to - from) * Math.max(1, word.weight)) / total;
    result.push({ position: word.position, start: Math.round(start), end: Math.round(end) });
    start = end;
  }
}
