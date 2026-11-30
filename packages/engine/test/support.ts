// Test helpers: the model's vocabulary by name, a made-up calibration with the real file's shape, scripted token
// streams and SDK-like chunks. No audio and no real calibration numbers: unit tests pin behaviour, not the model.
import { readCalibration } from '../src/calibration.ts';
import type { Calibration } from '../src/calibration.ts';
import type { CtcHead } from '../src/ctc.ts';
import type { HifzLevel } from '../src/gate.ts';
import { RecitationSession } from '../src/session.ts';
import type { TakeHeads } from '../src/session.ts';
import type { SessionAyahInput, SettledChunk, SdkToken, Strictness, WordEvent } from '../src/types.ts';
import { buildVocabulary, idsFromNames } from '../src/vocabulary.ts';
import type { Vocabulary } from '../src/vocabulary.ts';

// The model's 38 token names in id order (model.tokens of TajweedFormer V4)
export const TOKEN_NAMES = ['<blk>', '|', 'ء', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي', 'ں', 'a', 'i', 'u', 'aa', 'ii', 'uu', '<foreign>'];

export const vocabulary: Vocabulary = buildVocabulary(TOKEN_NAMES);

// Ids for space-separated token names
export function ids(names: string): number[] {
  return idsFromNames(vocabulary, names);
}

// A calibration with the shape of quranlab.tajweed-calibration/1 and made-up numbers
export function testCalibration(overrides: { wordStatus?: string; consSubStatus?: string } = {}): Calibration {
  const site = (status: string, threshold: number) => ({ status, thresholds: { strict: threshold + 2, balanced: threshold, sensitive: threshold - 2, very_sensitive: threshold - 4 } });
  return readCalibration({
    format: 'quranlab.tajweed-calibration/1',
    model_id: 'test',
    tokens_sha256: 'test',
    default_context: 'c16_l64',
    contexts: {
      c16_l64: {
        fusion: { heads: ['log_probs', 'inter1_log_probs'], a: { cons_sub: 0.5, cons_del: 0.5, default: 0.8 }, clip: [-30, 30] },
        sites: {
          vowel_sub: site('validated', -1),
          vowel_del: site('validated', -1),
          vowel_ins: site('validated', -1),
          short_to_long: site('validated', -1),
          long_to_short: site('validated', -1),
          cons_sub: site(overrides.consSubStatus ?? 'validated', -1),
          cons_del: site('validated', -1),
          insertion: site('off', 20),
        },
        word: { status: overrides.wordStatus ?? 'validated', presets: { strict: { tau: 7 }, general: { tau: 5 }, beginner: { tau: 3 } } },
      },
    },
  });
}

// A made-up surah: three ayahs of distinct words, so a test can say exactly which word it means
export const SAMPLE_AYAHS: string[][] = [
  ['ق u ل', 'ه u و a', 'ر a ب i', 'ن aa س i'],
  ['م a ل i ك i', 'ء i ل aa ه i', 'ن aa س'],
  ['م i ن', 'ش a ر i', 'و a س و aa س i', 'خ a ن aa س'],
];

// Session ayahs for the sample surah (keys 900:a:w), optionally with an optional, scored Bismillah prefix
export function sampleSessionAyahs(withBismillah = false): SessionAyahInput[] {
  const ayahs: SessionAyahInput[] = SAMPLE_AYAHS.map((words, ayahIndex) => ({
    key: `900:${ayahIndex + 1}`,
    kind: 'ayah',
    optional: false,
    scored: true,
    words: words.map((names, wordIndex) => ({ wordKey: `900:${ayahIndex + 1}:${wordIndex + 1}`, part: 1, partCount: 1, units: ids(names) })),
  }));
  if (!withBismillah) return ayahs;
  const bismillah = ['ب i س م i', 'ل aa ه i', 'ر a ح م aa ن i', 'ر a ح ii م'];
  return [{ key: '900:0', kind: 'bismillah', optional: true, scored: true, words: bismillah.map((names, index) => ({ wordKey: `900:0:${index + 1}`, part: 1, partCount: 1, units: ids(names) })) }, ...ayahs];
}

// The units of sample word `ayah:word` (1-based) as names, for building heard streams
export function sampleWord(ayah: number, word: number): string {
  return SAMPLE_AYAHS[ayah - 1]?.[word - 1] ?? '';
}

// One piece of a scripted recitation: words said back to back, or a silence
export type ScriptPart = { say: string[] } | { pauseMs: number };

const UNIT_STEP_MS = 80;

// Turns a script into decoded tokens: 80 ms between units, a pause where the script says
export function scriptTokens(script: ScriptPart[], startMs = 1000): SdkToken[] {
  const tokens: SdkToken[] = [];
  let timeMs = startMs;
  for (const part of script) {
    if ('pauseMs' in part) {
      timeMs += part.pauseMs;
      continue;
    }
    for (const id of part.say.flatMap((names) => ids(names))) {
      tokens.push({ id, firstMs: timeMs, peakMs: timeMs, lastMs: timeMs, confidence: 0.98 });
      timeMs += UNIT_STEP_MS;
    }
  }
  return tokens;
}

// Splits tokens into 320 ms chunks, each settling the tokens that ended at least one chunk earlier, and running on
// through extra silent chunks after the last token (a take ending after a silence)
export function chunksOf(tokens: SdkToken[], trailingSilenceMs = 2000, chunkMs = 320): SettledChunk[] {
  const lastMs = (tokens[tokens.length - 1]?.lastMs ?? 0) + trailingSilenceMs;
  const chunks: SettledChunk[] = [];
  let next = 0;
  for (let endMs = chunkMs; endMs <= lastMs + chunkMs; endMs += chunkMs) {
    const settledTokens: SdkToken[] = [];
    while (next < tokens.length && (tokens[next]?.lastMs ?? Infinity) + 40 <= endMs - chunkMs) {
      settledTokens.push(tokens[next] as SdkToken);
      next++;
    }
    chunks.push({ endMs, settledTokens, isFinal: false });
  }
  const last = chunks[chunks.length - 1];
  if (last !== undefined) {
    last.settledTokens.push(...tokens.slice(next));
    last.isFinal = true;
  }
  return chunks;
}

// Runs a script through a fresh session (no heads, so no scoring) and returns every event
export function runScript(script: ScriptPart[], options: { ayahs?: SessionAyahInput[]; strictness?: Strictness; trailingSilenceMs?: number } = {}): { events: WordEvent[]; session: RecitationSession } {
  const session = new RecitationSession({
    vocabulary,
    calibration: testCalibration(),
    strictness: options.strictness ?? 'standard',
    tempo: 'tadwir',
    ayahs: options.ayahs ?? sampleSessionAyahs(),
  });
  const events: WordEvent[] = [];
  for (const chunk of chunksOf(scriptTokens(script), options.trailingSilenceMs)) {
    events.push(...session.pushChunk(chunk));
  }
  events.push(...session.finishTake(null));
  return { events, session };
}

const SPELLED_PROBABILITY = 0.9;

// A CTC head that says exactly the tokens, each on its own 40 ms frames, and blank everywhere else (the rest of each
// frame's mass spread evenly), so a session can score a scripted take
export function headSaying(tokens: readonly SdkToken[], endMs: number): CtcHead {
  const classes = vocabulary.names.length;
  const frames = Math.ceil(endMs / 40) + 1;
  const targets = new Int32Array(frames).fill(vocabulary.blank);
  for (const token of tokens) {
    for (let frame = Math.floor(token.firstMs / 40); frame <= Math.floor(token.lastMs / 40) && frame < frames; frame++) targets[frame] = token.id;
  }
  const values = new Float32Array(frames * classes).fill(Math.log((1 - SPELLED_PROBABILITY) / (classes - 1)));
  targets.forEach((target, frame) => {
    values[frame * classes + target] = Math.log(SPELLED_PROBABILITY);
  });
  return { frameMs: 40, frames, classes, values };
}

// Runs a script through a fresh session whose heads say exactly the scripted tokens, so every run is scored
export function runScoredScript(script: ScriptPart[], options: { ayahs: SessionAyahInput[]; strictness?: Strictness; gate?: HifzLevel }): { events: WordEvent[]; session: RecitationSession } {
  const gate = options.gate === undefined ? {} : { gate: { level: options.gate } };
  const session = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: options.strictness ?? 'standard', tempo: 'tadwir', ayahs: options.ayahs, ...gate });
  const tokens = scriptTokens(script);
  const chunks = chunksOf(tokens);
  const head = headSaying(tokens, chunks.at(-1)?.endMs ?? 0);
  const heads: TakeHeads = { logProbs: head, inter1: head, timing: null };
  session.startTake(0, heads);
  const events = chunks.flatMap((chunk) => [...session.pushChunk(chunk), ...session.scoreSettledRuns(heads)]);
  events.push(...session.finishTake(heads));
  return { events, session };
}

// The word keys of events of one type, in order
export function keysOf(events: WordEvent[], type: WordEvent['type']): string[] {
  return events.filter((event) => event.type === type).map((event) => ('wordKey' in event ? event.wordKey : 'ayahKey' in event ? event.ayahKey : ''));
}
