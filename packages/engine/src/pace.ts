// Pace (ALIGNMENT_ENGINE §4): the length of one ḥaraka for this reciter right now. The learner's tempo sets a prior and
// an allowed band; the estimate follows the median of recent short-vowel spans inside that band.
import type { Tempo } from './types.ts';

// Prior and allowed band of one ḥaraka in ms. [P0] placeholders until calibrated on the corpus (§4.1)
export interface TempoBand {
  priorMs: number;
  lowMs: number;
  highMs: number;
}

export const TEMPO_BANDS: Record<Tempo, TempoBand> = {
  // Auto: the Tadwīr prior, and a band wide enough for Hadr to Taḥqīq, so the estimate simply follows the reciter
  auto: { priorMs: 210, lowMs: 90, highMs: 450 },
  hadr: { priorMs: 140, lowMs: 90, highMs: 200 },
  tadwir: { priorMs: 210, lowMs: 150, highMs: 290 },
  tahqiq: { priorMs: 300, lowMs: 220, highMs: 450 },
};

const RECENT_SAMPLES = 24;
const PRIOR_WEIGHT = 8;
const MISMATCH_AFTER_MS = 30_000;
const MIN_BREATH_PAUSE_MS = 300;
const BREATH_PAUSE_HARAKAT = 4;
const MIN_STUCK_MS = 2500;
const STUCK_HARAKAT = 12;

// Follows the ḥaraka length through a session
export class PaceEstimator {
  private readonly band: TempoBand;
  private readonly tempo: Tempo;
  private readonly samples: number[] = [];
  private outsideBandSinceMs: number | null = null;
  private mismatchReported = false;

  // Starts at the tempo's prior
  constructor(tempo: Tempo) {
    this.tempo = tempo;
    this.band = TEMPO_BANDS[tempo];
  }

  // Adds the span of one settled short vowel (not at a pause, not word-final, confident enough).
  // Returns the tempo to suggest when the reciter has stayed outside the band for 30 s, once
  addSample(spanMs: number, atMs: number): Tempo | null {
    this.samples.push(spanMs);
    if (this.samples.length > RECENT_SAMPLES) this.samples.shift();
    return this.checkMismatch(atMs);
  }

  // The blended, clamped ḥaraka estimate: (n·median + k·prior) / (n + k), inside the tempo band
  harakaMs(): number {
    const count = this.samples.length;
    const blended = (count * this.rawMedianMs() + PRIOR_WEIGHT * this.band.priorMs) / (count + PRIOR_WEIGHT);
    return Math.min(this.band.highMs, Math.max(this.band.lowMs, count === 0 ? this.band.priorMs : blended));
  }

  // How many samples the estimate rests on
  sampleCount(): number {
    return this.samples.length;
  }

  // A silence this long after a word means the reciter stopped on it (§6.2)
  breathPauseMs(): number {
    return Math.max(MIN_BREATH_PAUSE_MS, BREATH_PAUSE_HARAKAT * this.harakaMs());
  }

  // No progress for this long means the reciter is stuck (§3.4)
  stuckMs(): number {
    return Math.max(MIN_STUCK_MS, STUCK_HARAKAT * this.harakaMs());
  }

  // The median of the recent samples, unclamped (the prior when there are none)
  private rawMedianMs(): number {
    if (this.samples.length === 0) return this.band.priorMs;
    const sorted = [...this.samples].sort((first, second) => first - second);
    return sorted[Math.floor(sorted.length / 2)] ?? this.band.priorMs;
  }

  // Tracks how long the unclamped median has stayed outside the band and suggests the tempo that fits it
  private checkMismatch(atMs: number): Tempo | null {
    if (this.tempo === 'auto') return null;
    const median = this.rawMedianMs();
    const outside = this.samples.length >= PRIOR_WEIGHT && (median < this.band.lowMs || median > this.band.highMs);
    if (!outside) {
      this.outsideBandSinceMs = null;
      return null;
    }
    this.outsideBandSinceMs ??= atMs;
    if (this.mismatchReported || atMs - this.outsideBandSinceMs < MISMATCH_AFTER_MS) return null;
    this.mismatchReported = true;
    return tempoFor(median, this.tempo);
  }
}

// The tempo whose band holds the ḥaraka length, or the nearest one
export function tempoFor(harakaMs: number, current: Tempo): Tempo {
  const order: Tempo[] = ['hadr', 'tadwir', 'tahqiq'];
  // Auto is never suggested: it is a choice of the learner, not a pace
  const inside = order.find((tempo) => harakaMs >= TEMPO_BANDS[tempo].lowMs && harakaMs <= TEMPO_BANDS[tempo].highMs && tempo !== current);
  if (inside !== undefined) return inside;
  return harakaMs < TEMPO_BANDS.tadwir.priorMs ? 'hadr' : 'tahqiq';
}
