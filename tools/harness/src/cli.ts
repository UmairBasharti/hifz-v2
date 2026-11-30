import { parseArgs } from 'node:util';
import { runBenchmark } from './commands/benchmark.ts';
import { runEngineVectors } from './commands/engine-vectors.ts';
import { runEvaluate } from './commands/evaluate.ts';
import { runModelInfo } from './commands/model-info.ts';
import { runReferenceCheck } from './commands/reference-check.ts';
import { runRegress } from './commands/regress.ts';
import { runSampleClips } from './commands/sample-clips.ts';
import { runTranscribe } from './commands/transcribe.ts';
import { describeFailure, HarnessSetupError } from './sdk.ts';

const USAGE = `HifzAI Phase 0 harness

Run from tools/harness (or from the repo root as "pnpm harness <command> ..."):

  pnpm model-info                       Download the model and save what it is (checks 0.1, 0.9, 0.10)
  pnpm sample-clips                     Run the model's own sample clips: no microphone or recording needed (0.1)
       --context <name>                 A model context other than the default (e.g. c8_l64)
  pnpm transcribe <file.wav> [...]      Run recordings through the model (latency, words heard)
       --context <name>                 A model context other than the default (e.g. c8_l64)
       --save-heads                     Also save every head as raw float32 for engine work
  pnpm reference-check                  Compare the model's word boundaries with our 6,236 ayahs (0.6, 0.7)
       --quran-data <path>              the Quran text (default: what fetch-quran-text downloaded)
  pnpm evaluate <run> --range <r>       Phase 1: a saved take (transcribe --save-heads) through the engine;
                                        r is 112, 105-114 or 2:1-2:5. Reports red flags per 100 words (0.8)
                                        and the engine's time per chunk
  pnpm regress                          Every take in corpus.json through the engine: baselines, seeded
                                        mistakes and speed must hold (run after every engine change)
  pnpm engine-vectors                   Quran Lab's engine vectors for out/calibration.json (downloaded once,
                                        sha256 checked) through our Scorer: every LLR and flag must match
  pnpm benchmark <step> <config>        Quran Lab's correct recitations (HF_TOKEN in .env): fetch [--limit n |
                                        --per-reciter n (a fair sample)],
                                        transcribe, score (clips with any mark per level, gate, madd)

Keys: copy .env.example to .env and fill in the desktop key and app id (docs/PHASE0.md, step 1).`;

// Picks the command from the first argument, runs it, and turns failures into a readable message and exit code
async function main(): Promise<void> {
  const [commandName, ...commandArguments] = process.argv.slice(2);
  try {
    process.exitCode = await runCommand(commandName, commandArguments);
  } catch (error) {
    console.error(`\n${describeFailure(error)}`);
    process.exitCode = error instanceof HarnessSetupError ? 2 : 1;
  }
}

// Parses the arguments of one command and runs it, returning its exit code
async function runCommand(commandName: string | undefined, commandArguments: string[]): Promise<number> {
  if (commandName === 'model-info') {
    return runModelInfo();
  }
  if (commandName === 'sample-clips') {
    const parsed = parseArgs({ args: commandArguments, options: { context: { type: 'string' } } });
    return runSampleClips(parsed.values.context);
  }
  if (commandName === 'transcribe') {
    const parsed = parseArgs({
      args: commandArguments,
      allowPositionals: true,
      options: { context: { type: 'string' }, 'save-heads': { type: 'boolean', default: false } },
    });
    return runTranscribe({ wavPaths: parsed.positionals, context: parsed.values.context, saveHeads: parsed.values['save-heads'] });
  }
  if (commandName === 'reference-check') {
    const parsed = parseArgs({ args: commandArguments, options: { 'quran-data': { type: 'string' } } });
    return runReferenceCheck(parsed.values['quran-data']);
  }
  if (commandName === 'evaluate') {
    const parsed = parseArgs({ args: commandArguments, allowPositionals: true, options: { range: { type: 'string' }, swap: { type: 'string' }, gate: { type: 'string' }, trace: { type: 'string' }, scoring: { type: 'string' } } });
    const runName = parsed.positionals[0];
    if (runName === undefined || parsed.values.range === undefined) {
      throw new HarnessSetupError('evaluate needs a saved run and a range, for example: pnpm evaluate take-20261119-170314 --range 105-114');
    }
    const swap = parsed.values.swap?.split(',').map((key) => key.trim());
    const gate = parsed.values.gate;
    const trace = parsed.values.trace?.split(',').map((key) => key.trim());
    if (gate !== undefined && gate !== 'easy' && gate !== 'normal' && gate !== 'strict') throw new HarnessSetupError(`--gate must be easy, normal or strict (got "${gate}")`);
    return runEvaluate({ runName, range: parsed.values.range, ...(swap === undefined ? {} : { swap }), ...(gate === undefined ? {} : { gate }), ...(trace === undefined ? {} : { trace }), ...scoringOption(parsed.values.scoring) });
  }
  if (commandName === 'regress') {
    return runRegress();
  }
  if (commandName === 'engine-vectors') {
    return runEngineVectors();
  }
  if (commandName === 'benchmark') {
    const parsed = parseArgs({ args: commandArguments, allowPositionals: true, options: { limit: { type: 'string' }, 'per-reciter': { type: 'string' } } });
    const limit = parsed.values.limit === undefined ? undefined : Number(parsed.values.limit);
    const perReciter = parsed.values['per-reciter'] === undefined ? undefined : Number(parsed.values['per-reciter']);
    return runBenchmark(parsed.positionals[0], parsed.positionals[1], limit, perReciter);
  }
  console.log(USAGE);
  return commandName === undefined || commandName === 'help' ? 0 : 2;
}

await main();

// --scoring settled|instant: read-along scoring to replay a take with (the engine's default when absent)
function scoringOption(value: string | undefined): { scoring?: 'instant' | 'settled' } {
  if (value === undefined) return {};
  if (value !== 'instant' && value !== 'settled') throw new HarnessSetupError(`--scoring must be instant or settled, not ${value}`);
  return { scoring: value };
}
