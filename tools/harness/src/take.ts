import type { TajweedClip, TajweedDecoded, TajweedEvent, TajweedHeads, TajweedModel } from '@quran-lab/tajweedformer';
import type { ChunkSettleRecord } from './latency.ts';

// What one take is fed: a recording's samples, or one of the model's own sample clips
export type TakeSource = { samples: Float32Array; sampleRate: number } | { clip: TajweedClip };

// What one finished take produced
export interface TakeResult {
  decoded: TajweedDecoded;
  heads: TajweedHeads;
  chunkRecords: ChunkSettleRecord[];
  events: TajweedEvent[];
  computeMs: number;
}

// Feeds the whole source to one take as fast as this PC allows, collecting every chunk's settle count and every event
export async function runTake(model: TajweedModel, source: TakeSource, contextName: string, saveHeads: boolean): Promise<TakeResult> {
  const events: TajweedEvent[] = [];
  const chunkRecords: ChunkSettleRecord[] = [];
  const startedAt = performance.now();
  const session = await model.listen({
    ...('clip' in source ? { from: source.clip } : { from: source.samples, sampleRate: source.sampleRate }),
    pace: 'fast',
    context: contextName,
    heads: saveHeads ? 'all' : undefined,
    onEvent: (event) => events.push(event),
  });
  let lastDecoded: TajweedDecoded | null = null;
  for await (const chunk of session.chunks) {
    chunkRecords.push({ endMs: chunk.endMs, settled: chunk.decoded.settled, isFinal: chunk.decoded.isFinal });
    lastDecoded = chunk.decoded;
  }
  const heads = await session.finish();
  const computeMs = Math.round(performance.now() - startedAt);
  return { decoded: lastDecoded ?? heads.decoded(), heads, chunkRecords, events, computeMs };
}
