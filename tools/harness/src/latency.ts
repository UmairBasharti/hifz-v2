// A token's time is the start of a 40 ms frame, so its sound ends at lastMs + 40 (SDK AGENTS.md, "What a chunk carries")
export const TOKEN_FRAME_MS = 40;

// What one chunk said about the take: where it ends in the audio, how many leading tokens were settled by then,
// and whether it was the take's last chunk
export interface ChunkSettleRecord {
  endMs: number;
  settled: number;
  isFinal: boolean;
}

// The two fields of a decoded token the latency measurement needs
export interface TokenTiming {
  id: number;
  lastMs: number;
}

// For each sound token (word bars left out), how long after its sound ended (in audio time) a chunk first reported
// it as settled. Tokens first settled by the take's final chunk are left out: the end of the audio forced them, which
// says nothing about live latency. The model emits no word bars in connected recitation (seen on every sample clip,
// 2026-11-19), so word ends can't be read from the heard tokens; every word ends on one of these tokens, so their
// spread stands in for word-end latency until the Tracker aligns words. On a phone, chunk compute time adds to this.
export function tokenSettleLatencies(
  finalTokens: readonly TokenTiming[],
  chunkRecords: readonly ChunkSettleRecord[],
  wordBarId: number,
): number[] {
  const latencies: number[] = [];
  for (let tokenIndex = 0; tokenIndex < finalTokens.length; tokenIndex++) {
    const token = finalTokens[tokenIndex];
    if (token === undefined || token.id === wordBarId) {
      continue;
    }
    const settlingChunk = chunkRecords.find((record) => record.settled > tokenIndex);
    if (settlingChunk === undefined || settlingChunk.isFinal) {
      continue;
    }
    latencies.push(settlingChunk.endMs - (token.lastMs + TOKEN_FRAME_MS));
  }
  return latencies;
}
