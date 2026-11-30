import fs from 'node:fs';

// Mono audio decoded from a WAV file, ready to hand to the SDK
export interface DecodedAudio {
  samples: Float32Array;
  sampleRate: number;
  sourceChannelCount: number;
  durationMs: number;
}

// The parts of the "fmt " chunk the decoder needs
interface WavFormat {
  formatCode: number;
  channelCount: number;
  sampleRate: number;
  blockAlign: number;
  bitsPerSample: number;
}

const FORMAT_PCM_INTEGER = 1;
const FORMAT_IEEE_FLOAT = 3;
const FORMAT_EXTENSIBLE = 0xfffe;

// Reads a WAV file from disk and decodes it to mono float samples
export function readWavFile(filePath: string): DecodedAudio {
  const fileBytes = fs.readFileSync(filePath);
  return decodeWav(new Uint8Array(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength));
}

// Decodes WAV bytes (8, 16, 24 or 32-bit integer PCM, or 32-bit float; any channel count) to mono float samples
export function decodeWav(fileBytes: Uint8Array): DecodedAudio {
  const view = new DataView(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength);
  if (view.byteLength < 12 || readFourCharacterCode(view, 0) !== 'RIFF' || readFourCharacterCode(view, 8) !== 'WAVE') {
    throw new Error('Not a WAV file: the RIFF/WAVE header is missing');
  }

  let format: WavFormat | null = null;
  let dataOffset = -1;
  let dataLength = 0;
  let chunkOffset = 12;
  while (chunkOffset + 8 <= view.byteLength) {
    const chunkId = readFourCharacterCode(view, chunkOffset);
    const chunkLength = view.getUint32(chunkOffset + 4, true);
    const bodyOffset = chunkOffset + 8;
    if (chunkId === 'fmt ') {
      format = readFormatChunk(view, bodyOffset, chunkLength);
    } else if (chunkId === 'data' && dataOffset < 0) {
      dataOffset = bodyOffset;
      dataLength = Math.min(chunkLength, view.byteLength - bodyOffset);
    }
    chunkOffset = bodyOffset + chunkLength + (chunkLength % 2);
  }

  if (format === null) {
    throw new Error('WAV file has no "fmt " chunk, so its sample format is unknown');
  }
  if (dataOffset < 0) {
    throw new Error('WAV file has no "data" chunk, so it holds no audio');
  }
  return decodeSamples(view, format, dataOffset, dataLength);
}

// Encodes mono float samples as a 16-bit PCM WAV file (used by tests and to save trimmed clips)
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataLength = samples.length * 2;
  const fileBytes = new Uint8Array(44 + dataLength);
  const view = new DataView(fileBytes.buffer);
  writeFourCharacterCode(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeFourCharacterCode(view, 8, 'WAVE');
  writeFourCharacterCode(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, FORMAT_PCM_INTEGER, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeFourCharacterCode(view, 36, 'data');
  view.setUint32(40, dataLength, true);
  for (let index = 0; index < samples.length; index++) {
    const clamped = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(44 + index * 2, Math.round(clamped * 32767), true);
  }
  return fileBytes;
}

// Reads the format fields, looking inside WAVE_FORMAT_EXTENSIBLE for the real format code
function readFormatChunk(view: DataView, bodyOffset: number, chunkLength: number): WavFormat {
  if (chunkLength < 16) {
    throw new Error(`WAV "fmt " chunk is ${chunkLength} bytes; at least 16 are needed`);
  }
  let formatCode = view.getUint16(bodyOffset, true);
  if (formatCode === FORMAT_EXTENSIBLE && chunkLength >= 40) {
    formatCode = view.getUint16(bodyOffset + 24, true);
  }
  return {
    formatCode,
    channelCount: view.getUint16(bodyOffset + 2, true),
    sampleRate: view.getUint32(bodyOffset + 4, true),
    blockAlign: view.getUint16(bodyOffset + 12, true),
    bitsPerSample: view.getUint16(bodyOffset + 14, true),
  };
}

// Turns the interleaved sample bytes into one mono channel by averaging the channels
function decodeSamples(view: DataView, format: WavFormat, dataOffset: number, dataLength: number): DecodedAudio {
  if (format.channelCount < 1 || format.blockAlign < 1 || format.sampleRate < 1) {
    throw new Error(`WAV format is invalid: ${format.channelCount} channels, block align ${format.blockAlign}, ${format.sampleRate} Hz`);
  }
  const readSample = chooseSampleReader(format);
  const bytesPerSample = format.bitsPerSample / 8;
  const frameCount = Math.floor(dataLength / format.blockAlign);
  const samples = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame++) {
    const frameOffset = dataOffset + frame * format.blockAlign;
    let channelSum = 0;
    for (let channel = 0; channel < format.channelCount; channel++) {
      channelSum += readSample(view, frameOffset + channel * bytesPerSample);
    }
    samples[frame] = channelSum / format.channelCount;
  }
  return {
    samples,
    sampleRate: format.sampleRate,
    sourceChannelCount: format.channelCount,
    durationMs: Math.round((frameCount / format.sampleRate) * 1000),
  };
}

// Picks the function that reads one sample as a float in -1..1 for this format
function chooseSampleReader(format: WavFormat): (view: DataView, offset: number) => number {
  const formatKey = `${format.formatCode}:${format.bitsPerSample}`;
  const readers: Record<string, (view: DataView, offset: number) => number> = {
    [`${FORMAT_PCM_INTEGER}:8`]: (view, offset) => (view.getUint8(offset) - 128) / 128,
    [`${FORMAT_PCM_INTEGER}:16`]: (view, offset) => view.getInt16(offset, true) / 32768,
    [`${FORMAT_PCM_INTEGER}:24`]: readSigned24BitSample,
    [`${FORMAT_PCM_INTEGER}:32`]: (view, offset) => view.getInt32(offset, true) / 2147483648,
    [`${FORMAT_IEEE_FLOAT}:32`]: (view, offset) => view.getFloat32(offset, true),
  };
  const reader = readers[formatKey];
  if (reader === undefined) {
    throw new Error(`Unsupported WAV sample format (format code ${format.formatCode}, ${format.bitsPerSample} bits); use 16-bit PCM or 32-bit float`);
  }
  return reader;
}

// Reads a little-endian signed 24-bit sample as a float in -1..1
function readSigned24BitSample(view: DataView, offset: number): number {
  const unsigned = view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16);
  const signed = unsigned >= 0x800000 ? unsigned - 0x1000000 : unsigned;
  return signed / 8388608;
}

// Reads a four-character RIFF chunk id
function readFourCharacterCode(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}

// Writes a four-character RIFF chunk id
function writeFourCharacterCode(view: DataView, offset: number, code: string): void {
  for (let index = 0; index < 4; index++) {
    view.setUint8(offset + index, code.charCodeAt(index));
  }
}
