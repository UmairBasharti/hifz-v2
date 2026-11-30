// Qalqalah (MASTER_PLAN #47, #70), read exactly as Quran Lab's engine guide gives it (step 12): a site is each of the
// five qalqalah letters (ب ج د ط ق) with no vowel after it; with e the end of its span in the word-chain alignment,
// P(burst) is the mean of attr_qalqalah's classes 1 and 2 over frames e + 2 to e + 13 (to the take's last frame if that
// comes first; no reading when frame e + 2 does not exist), and a site is flagged "missing" when P(burst) is under the
// preset's tau. The calibration keeps qalqalah experimental, so a flag counts only when the learner chose it (Strict,
// with a note), and its own notes say the check "almost never flags". This module only reads
import type { QalqalahCalibration } from './calibration.ts';
import type { CtcHead } from './ctc.ts';
import type { ChainSpan } from './timing.ts';
import { isVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

const QALQALAH_LETTERS = ['ب', 'ج', 'د', 'ط', 'ق'];
const FIRST_OFFSET = 2;
const FRAMES_READ = 12;

// One qalqalah site: where it is in the path, its P(burst) (null with no frames after it) and whether it is flagged
export interface QalqalahReading {
  unit: number;
  pBurst: number | null;
  flagged: boolean;
}

export interface QalqalahInput {
  vocabulary: Vocabulary;
  qalqalah: QalqalahCalibration;
  preset: string;
  path: readonly number[];
  spans: readonly ChainSpan[];
  // attr_qalqalah: per frame the probabilities of no burst (class 0) and of a burst (classes 1 and 2)
  attr: CtcHead;
  // The learner chose to hear about qalqalah (an experimental check is otherwise never flagged)
  chosen: boolean;
}

// Every qalqalah site of the path with its reading
export function readQalqalah(input: QalqalahInput): QalqalahReading[] {
  const letters = new Set(QALQALAH_LETTERS.map((name) => input.vocabulary.names.indexOf(name)).filter((id) => id >= 0));
  const shown = input.qalqalah.status === 'validated' || (input.qalqalah.status === 'experimental' && input.chosen);
  const readings: QalqalahReading[] = [];
  input.path.forEach((unit, index) => {
    if (!letters.has(unit) || isVowel(input.vocabulary, input.path[index + 1] ?? -1)) return;
    const pBurst = burstAfter(input.attr, input.spans[index]?.end ?? -1);
    readings.push({ unit: index, pBurst, flagged: shown && pBurst !== null && pBurst < input.qalqalah.tau(input.preset) });
  });
  return readings;
}

// The mean burst probability over the frames from e + 2, up to 12 of them, or null when frame e + 2 does not exist
function burstAfter(attr: CtcHead, end: number): number | null {
  const first = end + FIRST_OFFSET;
  if (end < 0 || first >= attr.frames) return null;
  const last = Math.min(attr.frames, first + FRAMES_READ);
  let total = 0;
  for (let frame = first; frame < last; frame++) {
    total += (attr.values[frame * attr.classes + 1] ?? 0) + (attr.values[frame * attr.classes + 2] ?? 0);
  }
  return total / (last - first);
}
