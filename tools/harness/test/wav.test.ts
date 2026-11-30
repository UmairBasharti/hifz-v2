import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeWav, encodeWavPcm16 } from '../src/wav.ts';

// Builds a WAV header + data for any format, so tests can cover formats encodeWavPcm16 does not write
function buildWav(formatCode: number, channelCount: number, sampleRate: number, bitsPerSample: number, dataBytes: Uint8Array): Uint8Array {
  const blockAlign = channelCount * (bitsPerSample / 8);
  const fileBytes = new Uint8Array(44 + dataBytes.length);
  const view = new DataView(fileBytes.buffer);
  const writeCode = (offset: number, code: string) => {
    for (let index = 0; index < 4; index++) view.setUint8(offset + index, code.charCodeAt(index));
  };
  writeCode(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes.length, true);
  writeCode(8, 'WAVE');
  writeCode(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, formatCode, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeCode(36, 'data');
  view.setUint32(40, dataBytes.length, true);
  fileBytes.set(dataBytes, 44);
  return fileBytes;
}

test('16-bit mono round-trips through encode and decode', () => {
  const original = new Float32Array([0, 0.5, -0.5, 0.25, -1]);
  const decoded = decodeWav(encodeWavPcm16(original, 16000));
  assert.equal(decoded.sampleRate, 16000);
  assert.equal(decoded.sourceChannelCount, 1);
  assert.equal(decoded.samples.length, original.length);
  for (let index = 0; index < original.length; index++) {
    assert.ok(Math.abs((decoded.samples[index] ?? 0) - (original[index] ?? 0)) < 1e-3, `sample ${index}`);
  }
});

test('stereo 16-bit is averaged to mono', () => {
  const data = new Uint8Array(8);
  const view = new DataView(data.buffer);
  view.setInt16(0, 16384, true);
  view.setInt16(2, 0, true);
  view.setInt16(4, -16384, true);
  view.setInt16(6, -16384, true);
  const decoded = decodeWav(buildWav(1, 2, 48000, 16, data));
  assert.equal(decoded.sourceChannelCount, 2);
  assert.deepEqual(Array.from(decoded.samples), [0.25, -0.5]);
});

test('32-bit float is read as-is', () => {
  const data = new Uint8Array(8);
  const view = new DataView(data.buffer);
  view.setFloat32(0, 0.75, true);
  view.setFloat32(4, -0.125, true);
  const decoded = decodeWav(buildWav(3, 1, 16000, 32, data));
  assert.deepEqual(Array.from(decoded.samples), [0.75, -0.125]);
});

test('24-bit negative samples keep their sign', () => {
  const data = new Uint8Array([0x00, 0x00, 0xc0]);
  const decoded = decodeWav(buildWav(1, 1, 16000, 24, data));
  assert.equal(decoded.samples[0], -0.5);
});

test('duration is computed from the frame count', () => {
  const decoded = decodeWav(encodeWavPcm16(new Float32Array(16000), 16000));
  assert.equal(decoded.durationMs, 1000);
});

test('a file that is not WAV is rejected with a clear message', () => {
  assert.throws(() => decodeWav(new TextEncoder().encode('ID3 this is an mp3 file')), /Not a WAV file/);
});

test('an unsupported format names the format', () => {
  assert.throws(() => decodeWav(buildWav(85, 1, 16000, 16, new Uint8Array(4))), /format code 85/);
});
