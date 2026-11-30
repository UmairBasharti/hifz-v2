// The Indo-Pak font as the app ships it (MUSHAF_DATA §6.3): QUL's "Indopak Nastaleeq" font with one entry added to its
// character map, the no-break space (U+00A0) drawn by the font's own space glyph. No glyph, and no rule for drawing one,
// changes (owner, 2026-11-28).
// Why: QUL's text writes a space between a word and its pause signs, and a rule of the font draws that space with no
// width so the signs sit against their word, as in print. The rule only works when the space and the signs are shaped
// together, and Android shapes text in pieces cut at every plain space, so on the phone the signs drifted toward the
// next word (36:52's group fell apart). Android does not cut at a no-break space, but the font has none, so Android
// took one from another font and cut there anyway. With the entry added, QUL's spaces before signs are written as
// no-break spaces (indopak-qul-text.ts) and each word is shaped in one piece, as QUL drew it
import fs from 'node:fs';

const NO_BREAK_SPACE = 0x00a0;
const SPACE = 0x0020;

// One table of the font file: its four-letter tag and its bytes
interface FontTable {
  tag: string;
  data: Buffer;
}

// Writes the app's copy of the Indo-Pak font, with the no-break space added, and checks the result
export function writeIndoPakFont(sourcePath: string, outPath: string): void {
  const tables = readTables(fs.readFileSync(sourcePath));
  const cmap = tables.find((table) => table.tag === 'cmap');
  if (cmap === undefined) throw new Error(`${sourcePath} has no cmap table`);
  const mappings = format4Mappings(cmap.data);
  const spaceGlyph = mappings.get(SPACE);
  if (spaceGlyph === undefined) throw new Error(`${sourcePath} has no space in its character map`);
  mappings.set(NO_BREAK_SPACE, spaceGlyph);
  cmap.data = cmapTable(format4Subtable(mappings));
  fs.writeFileSync(outPath, fontFile(tables));
  const written = readTables(fs.readFileSync(outPath)).find((table) => table.tag === 'cmap');
  if (written === undefined || format4Mappings(written.data).get(NO_BREAK_SPACE) !== spaceGlyph) {
    throw new Error(`${outPath}: the no-break space did not reach the character map`);
  }
}

// The tables of a TrueType font file, in the order their data appears in the file
function readTables(file: Buffer): FontTable[] {
  const tableCount = file.readUInt16BE(4);
  const records: { tag: string; offset: number; length: number }[] = [];
  for (let index = 0; index < tableCount; index++) {
    const record = 12 + index * 16;
    records.push({ tag: file.toString('latin1', record, record + 4), offset: file.readUInt32BE(record + 8), length: file.readUInt32BE(record + 12) });
  }
  records.sort((first, second) => first.offset - second.offset);
  return records.map((record) => ({ tag: record.tag, data: Buffer.from(file.subarray(record.offset, record.offset + record.length)) }));
}

// Every character and its glyph from the cmap table's Windows Unicode subtable (format 4)
function format4Mappings(cmap: Buffer): Map<number, number> {
  const encodingCount = cmap.readUInt16BE(2);
  for (let index = 0; index < encodingCount; index++) {
    const record = 4 + index * 8;
    const offset = cmap.readUInt32BE(record + 4);
    if (cmap.readUInt16BE(record) === 3 && cmap.readUInt16BE(record + 2) === 1 && cmap.readUInt16BE(offset) === 4) return readFormat4(cmap, offset);
  }
  throw new Error('The font has no Windows Unicode (3, 1) format 4 character map');
}

// The characters and glyphs of one format 4 subtable, starting at `offset` in the cmap table
function readFormat4(cmap: Buffer, offset: number): Map<number, number> {
  const segmentCount = cmap.readUInt16BE(offset + 6) / 2;
  const ends = offset + 14;
  const starts = ends + segmentCount * 2 + 2;
  const deltas = starts + segmentCount * 2;
  const rangeOffsets = deltas + segmentCount * 2;
  const mappings = new Map<number, number>();
  for (let segment = 0; segment < segmentCount; segment++) {
    const start = cmap.readUInt16BE(starts + segment * 2);
    const end = cmap.readUInt16BE(ends + segment * 2);
    const delta = cmap.readUInt16BE(deltas + segment * 2);
    const rangeOffsetAt = rangeOffsets + segment * 2;
    for (let code = start; code <= end && code !== 0xffff; code++) {
      const glyph = glyphOfSegment(cmap, code, start, delta, rangeOffsetAt);
      if (glyph !== 0) mappings.set(code, glyph);
    }
  }
  return mappings;
}

// One character's glyph in a format 4 segment: its code plus the segment's delta, or read from the glyph array
function glyphOfSegment(cmap: Buffer, code: number, start: number, delta: number, rangeOffsetAt: number): number {
  const rangeOffset = cmap.readUInt16BE(rangeOffsetAt);
  if (rangeOffset === 0) return (code + delta) & 0xffff;
  const glyph = cmap.readUInt16BE(rangeOffsetAt + rangeOffset + (code - start) * 2);
  return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
}

// A format 4 subtable for the mappings: one segment for each run of characters whose glyphs follow on, then the
// closing segment the format requires
function format4Subtable(mappings: Map<number, number>): Buffer {
  const segments: { start: number; end: number; delta: number }[] = [];
  for (const code of [...mappings.keys()].sort((first, second) => first - second)) {
    const delta = ((mappings.get(code) ?? 0) - code) & 0xffff;
    const last = segments[segments.length - 1];
    if (last !== undefined && last.end === code - 1 && last.delta === delta) last.end = code;
    else segments.push({ start: code, end: code, delta });
  }
  segments.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const count = segments.length;
  const searchRange = 2 * 2 ** Math.floor(Math.log2(count));
  const table = Buffer.alloc(16 + count * 8);
  table.writeUInt16BE(4, 0);
  table.writeUInt16BE(table.length, 2);
  table.writeUInt16BE(count * 2, 6);
  table.writeUInt16BE(searchRange, 8);
  table.writeUInt16BE(Math.floor(Math.log2(count)), 10);
  table.writeUInt16BE(count * 2 - searchRange, 12);
  segments.forEach((segment, index) => {
    table.writeUInt16BE(segment.end, 14 + index * 2);
    table.writeUInt16BE(segment.start, 16 + count * 2 + index * 2);
    table.writeUInt16BE(segment.delta, 16 + count * 4 + index * 2);
  });
  return table;
}

// A cmap table with the subtable under both Unicode encodings the font had: (0, 3) and the Windows (3, 1)
function cmapTable(subtable: Buffer): Buffer {
  const header = Buffer.alloc(20);
  header.writeUInt16BE(2, 2);
  header.writeUInt16BE(0, 4);
  header.writeUInt16BE(3, 6);
  header.writeUInt32BE(20, 8);
  header.writeUInt16BE(3, 12);
  header.writeUInt16BE(1, 14);
  header.writeUInt32BE(20, 16);
  return Buffer.concat([header, subtable]);
}

// A font file from its tables: the table directory (sorted by tag) with each table's checksum, the tables padded to
// four bytes, and the head table's whole-file checksum adjustment
function fontFile(tables: FontTable[]): Buffer {
  const head = tables.find((table) => table.tag === 'head');
  if (head === undefined) throw new Error('The font has no head table');
  head.data.writeUInt32BE(0, 8);
  const directoryLength = 12 + tables.length * 16;
  const offsets = new Map<string, number>();
  let offset = directoryLength;
  for (const table of tables) {
    offsets.set(table.tag, offset);
    offset += padded(table.data).length;
  }
  const directory = Buffer.alloc(directoryLength);
  const searchRange = 16 * 2 ** Math.floor(Math.log2(tables.length));
  directory.writeUInt32BE(0x00010000, 0);
  directory.writeUInt16BE(tables.length, 4);
  directory.writeUInt16BE(searchRange, 6);
  directory.writeUInt16BE(Math.floor(Math.log2(tables.length)), 8);
  directory.writeUInt16BE(tables.length * 16 - searchRange, 10);
  [...tables].sort((first, second) => (first.tag < second.tag ? -1 : 1)).forEach((table, index) => {
    const record = 12 + index * 16;
    directory.write(table.tag, record, 'latin1');
    directory.writeUInt32BE(checksum(table.data), record + 4);
    directory.writeUInt32BE(offsets.get(table.tag) ?? 0, record + 8);
    directory.writeUInt32BE(table.data.length, record + 12);
  });
  const file = Buffer.concat([directory, ...tables.map((table) => padded(table.data))]);
  file.writeUInt32BE((0xb1b0afba - checksum(file)) >>> 0, (offsets.get('head') ?? 0) + 8);
  return file;
}

// A table's bytes padded with zeros to a multiple of four
function padded(data: Buffer): Buffer {
  const extra = (4 - (data.length % 4)) % 4;
  return extra === 0 ? data : Buffer.concat([data, Buffer.alloc(extra)]);
}

// The TrueType checksum: the sum of the bytes read as big-endian 32-bit numbers, padded to four bytes
function checksum(data: Buffer): number {
  const bytes = padded(data);
  let sum = 0;
  for (let index = 0; index < bytes.length; index += 4) sum = (sum + bytes.readUInt32BE(index)) >>> 0;
  return sum;
}
