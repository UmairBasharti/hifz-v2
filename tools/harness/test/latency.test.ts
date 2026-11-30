import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOKEN_FRAME_MS, tokenSettleLatencies } from '../src/latency.ts';

const WORD_BAR = 1;

// Four sounds and one word bar
const tokens = [
  { id: 10, lastMs: 0 },
  { id: 11, lastMs: 80 },
  { id: WORD_BAR, lastMs: 120 },
  { id: 12, lastMs: 200 },
  { id: 13, lastMs: 280 },
];

test('each sound is measured from its end to the end of the first chunk that settles it; word bars are skipped', () => {
  const chunkRecords = [
    { endMs: 320, settled: 2, isFinal: false },
    { endMs: 640, settled: 4, isFinal: false },
    { endMs: 960, settled: 5, isFinal: false },
  ];
  const latencies = tokenSettleLatencies(tokens, chunkRecords, WORD_BAR);
  assert.deepEqual(latencies, [
    320 - (0 + TOKEN_FRAME_MS),
    320 - (80 + TOKEN_FRAME_MS),
    640 - (200 + TOKEN_FRAME_MS),
    960 - (280 + TOKEN_FRAME_MS),
  ]);
});

test('sounds first settled by the final chunk are left out, because the end of the audio forced them', () => {
  const chunkRecords = [
    { endMs: 320, settled: 2, isFinal: false },
    { endMs: 400, settled: 5, isFinal: true },
  ];
  assert.deepEqual(tokenSettleLatencies(tokens, chunkRecords, WORD_BAR), [320 - (0 + TOKEN_FRAME_MS), 320 - (80 + TOKEN_FRAME_MS)]);
});

test('a sound never reported as settled is left out instead of guessed', () => {
  const chunkRecords = [{ endMs: 320, settled: 1, isFinal: false }];
  assert.deepEqual(tokenSettleLatencies(tokens, chunkRecords, WORD_BAR), [320 - (0 + TOKEN_FRAME_MS)]);
});
