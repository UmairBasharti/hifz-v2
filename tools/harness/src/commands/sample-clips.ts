import path from 'node:path';
import { OUTPUT_DIR, displayPath, writeJsonFile } from '../files.ts';
import { tokenSettleLatencies } from '../latency.ts';
import { closeModel, openModel } from '../sdk.ts';
import { formatMillisecondSummary, summarize } from '../stats.ts';
import { runTake } from '../take.ts';

// Check 0.1 on the PC: runs every sample clip the model ships with (no microphone, no recording needed)
// and saves what the model heard, its speed on this machine, and how fast each sound settles
export async function runSampleClips(contextOption: string | undefined): Promise<number> {
  const opened = await openModel();
  try {
    const model = opened.model;
    const contextName = contextOption ?? model.defaultContext;
    if (model.sampleClips.length === 0) {
      console.log('This model build ships no sample clips.');
      return 3;
    }
    const results = [];
    for (const clip of model.sampleClips) {
      console.log(`\n${clip.name} (${clip.kind}, ${(clip.durationMs / 1000).toFixed(1)} s) · context ${contextName}`);
      const take = await runTake(model, { clip }, contextName, false);
      const latencies = tokenSettleLatencies(take.decoded.tokens, take.chunkRecords, model.tokens.wordBar);
      const latencySummary = summarize(latencies);
      const realTimeFactor = take.computeMs / Math.max(1, clip.durationMs);
      console.log(`  heard (${take.decoded.words.length} words, ${take.decoded.tokens.length} tokens): ${take.decoded.text}`);
      console.log(`  chunks: ${take.chunkRecords.length} · compute on this PC: ${take.computeMs} ms (real-time factor ${realTimeFactor.toFixed(3)})`);
      console.log(`  sound settle latency (audio time, end of take excluded): ${formatMillisecondSummary(latencySummary)}`);
      results.push({
        clip: { name: clip.name, kind: clip.kind, durationMs: clip.durationMs },
        context: contextName,
        computeMs: take.computeMs,
        realTimeFactor,
        text: take.decoded.text,
        wordCount: take.decoded.words.length,
        tokenCount: take.decoded.tokens.length,
        tokenSettleLatencyMs: { ...latencySummary, values: latencies },
        events: take.events,
      });
    }
    const reportPath = path.join(OUTPUT_DIR, 'sample-clips.json');
    writeJsonFile(reportPath, { checkedAt: new Date().toISOString(), model: { id: model.id, version: model.version, build: model.build }, results });
    console.log(`\nSaved ${displayPath(reportPath)}`);
    return 0;
  } finally {
    await closeModel(opened);
  }
}
