// Qalqalah as Quran Lab's engine guide reads it (step 12; MASTER_PLAN #70): the parts its engine vectors do not reach.
// The vectors themselves are checked by `pnpm engine-vectors` (tools/harness)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QalqalahCalibration } from '../src/calibration.ts';
import type { CtcHead } from '../src/ctc.ts';
import { readQalqalah } from '../src/qalqalah.ts';
import { ids, vocabulary } from './support.ts';

const EXPERIMENTAL: QalqalahCalibration = { status: 'experimental', tau: () => 0.5 };

// An attr_qalqalah head of the given length with the same burst probability on every frame
function attrOf(frames: number, burst: number): CtcHead {
  const values = new Float32Array(frames * 3);
  for (let frame = 0; frame < frames; frame++) {
    values[frame * 3] = 1 - burst;
    values[frame * 3 + 1] = burst / 2;
    values[frame * 3 + 2] = burst / 2;
  }
  return { frameMs: 20, frames, classes: 3, values };
}

// Spans of two frames each, laid end to end
function spansFor(count: number) {
  return Array.from({ length: count }, (_unused, index) => ({ start: index * 2, end: index * 2 + 2 }));
}

test('a qalqalah letter with no vowel after it is a site; with a vowel after it, it is not', () => {
  // ق u ل ه u و a ء a ح a د: ق has a vowel after it, the final د does not
  const path = ids('ق u ل ه u و a ء a ح a د');
  const readings = readQalqalah({ vocabulary, qalqalah: EXPERIMENTAL, preset: 'strict', path, spans: spansFor(path.length), attr: attrOf(60, 0.2), chosen: true });
  assert.deepEqual(readings.map((reading) => reading.unit), [11]);
  assert.ok(Math.abs((readings[0]?.pBurst ?? 0) - 0.2) < 1e-6);
  assert.equal(readings[0]?.flagged, true);
});

test('an experimental check flags only when chosen, and a take that ends too soon gives no reading', () => {
  const path = ids('ء a ح a د');
  const notChosen = readQalqalah({ vocabulary, qalqalah: EXPERIMENTAL, preset: 'strict', path, spans: spansFor(path.length), attr: attrOf(60, 0.2), chosen: false });
  assert.deepEqual(notChosen.map((reading) => reading.flagged), [false]);
  // The د ends at frame 10; frame 12 is past a take of 11 frames
  const cut = readQalqalah({ vocabulary, qalqalah: EXPERIMENTAL, preset: 'strict', path, spans: spansFor(path.length), attr: attrOf(11, 0.2), chosen: true });
  assert.deepEqual(cut.map((reading) => [reading.pBurst, reading.flagged]), [[null, false]]);
});
