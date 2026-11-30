// Reads Quran Lab's calibration.json (format quranlab.tajweed-calibration/1). Every threshold, weight and status the
// engine uses comes from here at runtime, because they change between model versions (AGENTS.md rule 7).
import type { SiteClass, Strictness } from './types.ts';

export const CALIBRATION_FORMAT = 'quranlab.tajweed-calibration/1';

export type ClassStatus = 'validated' | 'experimental' | 'off';

// The fusion of the two CTC heads for one context: llr = a·llr(log_probs) + (1 − a)·llr(inter1_log_probs), clipped
export interface Fusion {
  weights: Record<string, number>;
  defaultWeight: number;
  clipLow: number;
  clipHigh: number;
}

// The two cuts that bucket a madd ratio into 2, 4 or 6 counts
export interface MaddCuts {
  twoFour: number;
  fourSix: number;
}

// The madd block of a context (Quran Lab's engine guide, step 11): its status, the fewest short vowels a reading
// needs, each madd class's status (lāzim may be off on its own) and the cuts of a class at a preset
export interface MaddCalibration {
  status: ClassStatus;
  minShortVowels: number;
  classStatus(maddClass: string): ClassStatus;
  cuts(preset: string, maddClass: string): MaddCuts;
}

// The qalqalah block of a context (Quran Lab's engine guide, step 12): its status (experimental in model 4.0, so shown
// only when chosen) and the P(burst) under which a site is flagged at a preset
export interface QalqalahCalibration {
  status: ClassStatus;
  tau(preset: string): number;
}

// A typed view of one model's calibration
export interface Calibration {
  modelId: string;
  tokensSha256: string;
  defaultContext: string;
  contexts: string[];
  siteStatus(context: string, siteClass: SiteClass): ClassStatus;
  siteThreshold(context: string, siteClass: SiteClass, preset: string): number;
  fusion(context: string): Fusion;
  wordStatus(context: string): ClassStatus;
  wordTau(context: string, wordPreset: string): number;
  // The context's madd block, or null when it has none (then no madd is read)
  madd(context: string): MaddCalibration | null;
  // The context's qalqalah block, or null when it has none
  qalqalah(context: string): QalqalahCalibration | null;
}

// Quran Lab's site preset for each learner setting. Watch the naming: their `strict` gives the FEWEST flags,
// so our Lenient uses it (ALIGNMENT_ENGINE §8.2)
// Standard, the default, uses Quran Lab's `strict` set: their engine guide makes it the default for a learner ("the
// fewest false flags"), as the owner's rule asks (2026-11-27; engine 0.2.x used `balanced`). Lenient uses it too but
// shows clear mistakes only (policy.ts); Strict offers `balanced` as a choice
const SITE_PRESETS: Record<Strictness, string> = { lenient: 'strict', standard: 'strict', strict: 'balanced' };

// The `word` block has its own presets, named the same way round: `strict` flags least, `beginner` most
const WORD_PRESETS: Record<Strictness, string> = { lenient: 'strict', standard: 'strict', strict: 'general' };

// Owner decision O1 (2026-11-26): red needs Quran Lab's strictest threshold, the preset with the fewest false flags,
// for the site thresholds and for the per-word taus alike. Preset names, not threshold values (rule 7)
export const VERY_SURE_SITE_PRESET = 'strict';
export const VERY_SURE_WORD_PRESET = 'strict';
// A vowel slip (zabar / zer / pesh changed, dropped or added) is red at Quran Lab's default word preset instead: on the
// owner's correct takes vowel evidence that strong is rare (0 in six new takes, ~1 in 500 older words), while his
// deliberate vowel slips mostly reach it (2026-12-01, docs/REVIEW_2026-11-30.md §G); letters keep the strict preset
export const VOWEL_RED_WORD_PRESET = 'general';

// The calibration site preset for a learner setting
export function sitePresetFor(strictness: Strictness): string {
  return SITE_PRESETS[strictness];
}

// The calibration word preset for a learner setting
export function wordPresetFor(strictness: Strictness): string {
  return WORD_PRESETS[strictness];
}

// The fusion weight of a class's LLR on log_probs (the rest goes to inter1_log_probs)
export function fusionWeightFor(fusion: Fusion, siteClass: SiteClass): number {
  return fusion.weights[siteClass] ?? fusion.defaultWeight;
}

// Parses calibration.json, checking the format so a future, different file fails loudly instead of misreading
export function readCalibration(json: unknown): Calibration {
  const root = requireRecord(json, 'calibration.json');
  if (root['format'] !== CALIBRATION_FORMAT) {
    throw new Error(`Unsupported calibration format "${String(root['format'])}"; this engine reads ${CALIBRATION_FORMAT}`);
  }
  const contexts = requireRecord(root['contexts'], 'calibration.contexts');
  const contextBlock = (context: string): Record<string, unknown> => requireRecord(contexts[context], `calibration context "${context}"`);
  return {
    modelId: String(root['model_id'] ?? ''),
    tokensSha256: String(root['tokens_sha256'] ?? ''),
    defaultContext: String(root['default_context'] ?? Object.keys(contexts)[0] ?? ''),
    contexts: Object.keys(contexts),
    siteStatus: (context, siteClass) => readStatus(siteBlock(contextBlock(context), context, siteClass)['status']),
    siteThreshold: (context, siteClass, preset) => readSiteThreshold(contextBlock(context), context, siteClass, preset),
    fusion: (context) => readFusion(contextBlock(context), context),
    wordStatus: (context) => readStatus(requireRecord(contextBlock(context)['word'], `${context}.word`)['status']),
    wordTau: (context, wordPreset) => readWordTau(contextBlock(context), context, wordPreset),
    madd: (context) => readMadd(contextBlock(context), context),
    qalqalah: (context) => readQalqalah(contextBlock(context), context),
  };
}

// The qalqalah block of a context, or null when the context has none: qalqalah.preset_tau.<preset>, else qalqalah.tau
function readQalqalah(context: Record<string, unknown>, contextName: string): QalqalahCalibration | null {
  const qalqalah = optionalRecord(context['qalqalah']);
  if (qalqalah === null) return null;
  const presetTaus = optionalRecord(qalqalah['preset_tau']);
  return {
    status: readStatus(qalqalah['status']),
    tau: (preset) => {
      const presetTau = presetTaus?.[preset];
      return typeof presetTau === 'number' ? presetTau : requireNumber(qalqalah['tau'], `${contextName}.qalqalah.tau`);
    },
  };
}

// The madd block of a context, or null when the context has none
function readMadd(context: Record<string, unknown>, contextName: string): MaddCalibration | null {
  const madd = optionalRecord(context['madd']);
  if (madd === null) return null;
  const status = readStatus(madd['status']);
  return {
    status,
    minShortVowels: requireNumber(madd['min_short_vowels'], `${contextName}.madd.min_short_vowels`),
    classStatus: (maddClass) => {
      const classCuts = optionalRecord(optionalRecord(madd['cuts'])?.[maddClass]);
      return classCuts?.['status'] === undefined ? status : readStatus(classCuts['status']);
    },
    cuts: (preset, maddClass) => readMaddCuts(madd, contextName, preset, maddClass),
  };
}

// A class's cuts at a preset: madd.preset_cuts.<preset>.<class>, else madd.cuts.<class>, and for a class with no cuts
// the free ones; a "4|6" not above "2|4" is "2|4" (the guide's step 11)
function readMaddCuts(madd: Record<string, unknown>, contextName: string, preset: string, maddClass: string): MaddCuts {
  const presetCuts = optionalRecord(optionalRecord(madd['preset_cuts'])?.[preset]);
  const plainCuts = optionalRecord(madd['cuts']);
  const block = optionalRecord(presetCuts?.[maddClass]) ?? optionalRecord(plainCuts?.[maddClass]) ?? optionalRecord(presetCuts?.['free']) ?? optionalRecord(plainCuts?.['free']);
  const field = `${contextName}.madd cuts for ${maddClass} at ${preset}`;
  const twoFour = requireNumber(block?.['2|4'], `${field} "2|4"`);
  const fourSix = requireNumber(block?.['4|6'], `${field} "4|6"`);
  return { twoFour, fourSix: fourSix > twoFour ? fourSix : twoFour };
}

// One site class's block within a context
function siteBlock(context: Record<string, unknown>, contextName: string, siteClass: SiteClass): Record<string, unknown> {
  const sites = requireRecord(context['sites'], `${contextName}.sites`);
  return requireRecord(sites[siteClass], `${contextName}.sites.${siteClass}`);
}

// A site threshold in nats; a judge flags the site when the fused LLR is above it
function readSiteThreshold(context: Record<string, unknown>, contextName: string, siteClass: SiteClass, preset: string): number {
  const thresholds = requireRecord(siteBlock(context, contextName, siteClass)['thresholds'], `${contextName}.sites.${siteClass}.thresholds`);
  return requireNumber(thresholds[preset], `${contextName}.sites.${siteClass}.thresholds.${preset}`);
}

// The fusion weights and clip of a context
function readFusion(context: Record<string, unknown>, contextName: string): Fusion {
  const fusion = requireRecord(context['fusion'], `${contextName}.fusion`);
  const weightBlock = requireRecord(fusion['a'], `${contextName}.fusion.a`);
  const weights: Record<string, number> = {};
  for (const [name, value] of Object.entries(weightBlock)) {
    weights[name] = requireNumber(value, `${contextName}.fusion.a.${name}`);
  }
  const clip = Array.isArray(fusion['clip']) ? fusion['clip'] : [];
  return {
    weights,
    defaultWeight: requireNumber(weightBlock['default'], `${contextName}.fusion.a.default`),
    clipLow: requireNumber(clip[0], `${contextName}.fusion.clip[0]`),
    clipHigh: requireNumber(clip[1], `${contextName}.fusion.clip[1]`),
  };
}

// The word score threshold (tau) of a word preset
function readWordTau(context: Record<string, unknown>, contextName: string, wordPreset: string): number {
  const presets = requireRecord(requireRecord(context['word'], `${contextName}.word`)['presets'], `${contextName}.word.presets`);
  return requireNumber(requireRecord(presets[wordPreset], `${contextName}.word.presets.${wordPreset}`)['tau'], `${contextName}.word.presets.${wordPreset}.tau`);
}

// A status string, treating anything unknown as off (never shown)
function readStatus(value: unknown): ClassStatus {
  return value === 'validated' || value === 'experimental' ? value : 'off';
}

// The value as an object, or null when it is missing or not an object
function optionalRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

// The value as an object, or an error naming the missing field
function requireRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Calibration field ${field} is missing or not an object`);
  }
  return value as Record<string, unknown>;
}

// The value as a finite number, or an error naming the field
function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Calibration field ${field} is missing or not a number`);
  }
  return value;
}
