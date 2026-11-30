import path from 'node:path';
import type { TajweedCalibration } from '@quran-lab/tajweedformer';
import { OUTPUT_DIR, displayPath, writeJsonFile, writeTextFile } from '../files.ts';
import { asRecord, asString } from '../json.ts';
import { closeModel, openModel } from '../sdk.ts';
import type { OpenedModel } from '../sdk.ts';

// One calibration class in one context: its status and its threshold at each preset
interface SiteSummary {
  className: string;
  status: string | null;
  thresholds: Record<string, number | null>;
}

// The per-context blocks that are not site classes (madd, qalqalah, gemination, word)
interface ExtraBlockSummary {
  blockName: string;
  present: boolean;
  status: string | null;
}

// What calibration.json says for one model context
interface CalibrationContextSummary {
  contextName: string;
  sites: SiteSummary[];
  extraBlocks: ExtraBlockSummary[];
}

const EXTRA_BLOCK_NAMES = ['madd', 'qalqalah', 'gemination', 'word'];

// Phase 0 checks 0.1, 0.9, 0.10: downloads and opens the model, then saves and prints what it is
export async function runModelInfo(): Promise<number> {
  const opened = await openModel();
  try {
    const report = await buildModelReport(opened);
    const reportPath = path.join(OUTPUT_DIR, 'model-info.json');
    writeJsonFile(reportPath, report);
    const calibration = opened.model.calibration;
    if (calibration !== null) {
      writeTextFile(path.join(OUTPUT_DIR, 'calibration.json'), calibration.text);
    }
    printModelReport(opened, calibration);
    console.log(`\nSaved ${displayPath(reportPath)}${calibration !== null ? ' and out/calibration.json (verbatim)' : ''}`);
    return 0;
  } finally {
    await closeModel(opened);
  }
}

// Collects everything worth recording about the downloaded model into one JSON-ready object
async function buildModelReport(opened: OpenedModel): Promise<Record<string, unknown>> {
  const model = opened.model;
  const diagnosis = await opened.client.diagnose();
  const tokenNames = [];
  for (let tokenId = 0; tokenId < model.tokens.count; tokenId++) {
    tokenNames.push({ id: tokenId, name: model.tokens.name(tokenId) });
  }
  return {
    checkedAt: new Date().toISOString(),
    model: {
      id: model.id,
      version: model.version,
      build: model.build,
      defaultContext: model.defaultContext,
      contexts: model.contexts.map((contextName) => ({ name: contextName, chunkMs: model.chunkMs(contextName) })),
      backend: model.backend,
    },
    tokens: { count: model.tokens.count, blank: model.tokens.blank, wordBar: model.tokens.wordBar, names: tokenNames },
    calibration: model.calibration === null ? null : summarizeCalibration(model.calibration),
    reference: { available: model.reference !== null, downloaded: model.reference?.isDownloaded ?? null },
    sampleClips: model.sampleClips.map((clip) => ({ name: clip.name, kind: clip.kind, durationMs: clip.durationMs })),
    sharingOfferedByQuranLab: opened.client.sharing.isAvailable,
    diagnosis,
  };
}

// Summarizes calibration.json: presets, classes, and per context each class's status and thresholds
function summarizeCalibration(calibration: TajweedCalibration): Record<string, unknown> {
  return {
    format: calibration.format,
    sha256: calibration.sha256,
    presets: [...calibration.presets],
    classes: [...calibration.classes],
    contexts: calibration.contexts.map((contextName) => summarizeCalibrationContext(calibration, contextName)),
  };
}

// Reads one context's site statuses and thresholds, and which extra blocks it carries
function summarizeCalibrationContext(calibration: TajweedCalibration, contextName: string): CalibrationContextSummary {
  const contextBlock = calibration.context(contextName);
  const sitesBlock = asRecord(contextBlock?.['sites']);
  const sites = calibration.classes.map((className) => ({
    className,
    status: asString(asRecord(sitesBlock?.[className])?.['status']),
    thresholds: Object.fromEntries(
      calibration.presets.map((preset) => [preset, calibration.threshold(contextName, className, preset)]),
    ),
  }));
  const extraBlocks = EXTRA_BLOCK_NAMES.map((blockName) => {
    const block = asRecord(contextBlock?.[blockName]);
    return { blockName, present: block !== null, status: asString(block?.['status']) };
  });
  return { contextName, sites, extraBlocks };
}

// Prints the parts of the report a developer looks at first
function printModelReport(opened: OpenedModel, calibration: TajweedCalibration | null): void {
  const model = opened.model;
  console.log(`\nModel ${model.id} ${model.version} (build ${model.build.slice(0, 12)})`);
  console.log(`Contexts: ${model.contexts.map((contextName) => `${contextName} (${model.chunkMs(contextName)} ms)`).join(', ')}; default ${model.defaultContext}`);
  console.log(`Backend: ${model.backend.kind} / ${model.backend.name}`);
  console.log(`Vocabulary: ${model.tokens.count} tokens (blank ${model.tokens.blank}, word bar ${model.tokens.wordBar})`);
  console.log(`Reference units (model.reference): ${model.reference === null ? 'NOT AVAILABLE in this model build' : 'available'}`);
  console.log(`Recitation sharing offered by Quran Lab for this app: ${opened.client.sharing.isAvailable ? 'yes' : 'no'}`);
  if (calibration === null) {
    console.log('Calibration: NONE shipped with this model');
    return;
  }
  console.log(`\nCalibration ${calibration.format ?? '(no format)'} · presets: ${calibration.presets.join(', ')}`);
  for (const contextName of calibration.contexts) {
    printCalibrationContext(summarizeCalibrationContext(calibration, contextName), calibration.presets);
  }
}

// Prints one context's classes as "class  status  threshold per preset"
function printCalibrationContext(summary: CalibrationContextSummary, presets: readonly string[]): void {
  console.log(`\n  Context ${summary.contextName}`);
  for (const site of summary.sites) {
    const thresholds = presets.map((preset) => `${preset}=${formatThreshold(site.thresholds[preset])}`).join('  ');
    console.log(`    ${site.className.padEnd(14)} ${(site.status ?? '?').padEnd(13)} ${thresholds}`);
  }
  const blocks = summary.extraBlocks.map((block) => `${block.blockName}: ${block.present ? (block.status ?? 'present') : 'absent'}`);
  console.log(`    other blocks → ${blocks.join(' · ')}`);
}

// Formats a threshold in nats with two decimals, or "–" when the class has none at that preset
function formatThreshold(threshold: number | null | undefined): string {
  return typeof threshold === 'number' ? threshold.toFixed(2) : '–';
}
