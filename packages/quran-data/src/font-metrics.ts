// Reads how wide text is in a TrueType font, in em, from the font's own tables (cmap, hmtx, hhea, head). The app
// lays out a Madani page with these widths instead of measuring every line on the phone first, so a page's size is
// known before it is drawn. Only what a QCF page font needs: one advance width per character, no kerning (each word
// is one glyph, drawn as its own text on the phone)

// A space the font lacks is drawn by the phone's fallback font; Roboto's space is 507/2048 em
const FALLBACK_SPACE_EM = 507 / 2048;

// A font's character → advance width lookup
export interface FontMetrics {
  // The width of a string in em (the sum of its characters' advance widths); throws for a character the font lacks
  widthEm(text: string): number;
}

// The byte offset and length of each table, by tag
type Tables = Map<string, { offset: number; length: number }>;

// Reads the tables a width lookup needs from a .ttf file's bytes
export function readFontMetrics(bytes: Buffer, fontName: string): FontMetrics {
  const tables = readTableDirectory(bytes);
  const unitsPerEm = bytes.readUInt16BE(tableOffset(tables, 'head', fontName) + 18);
  const metricCount = bytes.readUInt16BE(tableOffset(tables, 'hhea', fontName) + 34);
  const advances = readAdvances(bytes, tableOffset(tables, 'hmtx', fontName), metricCount);
  const glyphOf = readCharacterMap(bytes, tableOffset(tables, 'cmap', fontName), fontName);
  return {
    widthEm(text: string): number {
      let units = 0;
      for (const character of text) {
        const codePoint = character.codePointAt(0) ?? 0;
        const glyph = glyphOf.get(codePoint);
        if (glyph === undefined && codePoint === 0x20) {
          units += FALLBACK_SPACE_EM * unitsPerEm;
          continue;
        }
        if (glyph === undefined) throw new Error(`${fontName} has no glyph for U+${codePoint.toString(16).toUpperCase()}`);
        units += advances[Math.min(glyph, advances.length - 1)] ?? 0;
      }
      return units / unitsPerEm;
    },
  };
}

// The table directory that follows the 12-byte font header
function readTableDirectory(bytes: Buffer): Tables {
  const tables: Tables = new Map();
  const count = bytes.readUInt16BE(4);
  for (let index = 0; index < count; index++) {
    const record = 12 + index * 16;
    const tag = bytes.toString('latin1', record, record + 4);
    tables.set(tag, { offset: bytes.readUInt32BE(record + 8), length: bytes.readUInt32BE(record + 12) });
  }
  return tables;
}

// Where a table starts, or a clear error naming the font and the missing table
function tableOffset(tables: Tables, tag: string, fontName: string): number {
  const table = tables.get(tag);
  if (table === undefined) throw new Error(`${fontName} has no '${tag}' table`);
  return table.offset;
}

// The advance width of each glyph that has its own (the last one repeats for the rest, as the format says)
function readAdvances(bytes: Buffer, offset: number, metricCount: number): number[] {
  const advances: number[] = [];
  for (let glyph = 0; glyph < metricCount; glyph++) advances.push(bytes.readUInt16BE(offset + glyph * 4));
  return advances;
}

// Character → glyph from the font's Unicode cmap subtable (format 12 preferred, else format 4)
function readCharacterMap(bytes: Buffer, offset: number, fontName: string): Map<number, number> {
  const count = bytes.readUInt16BE(offset + 2);
  const subtables: { format: number; start: number }[] = [];
  for (let index = 0; index < count; index++) {
    const record = offset + 4 + index * 8;
    const platform = bytes.readUInt16BE(record);
    const encoding = bytes.readUInt16BE(record + 2);
    const start = offset + bytes.readUInt32BE(record + 4);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode) subtables.push({ format: bytes.readUInt16BE(start), start });
  }
  const format12 = subtables.find((subtable) => subtable.format === 12);
  if (format12 !== undefined) return readFormat12(bytes, format12.start);
  const format4 = subtables.find((subtable) => subtable.format === 4);
  if (format4 !== undefined) return readFormat4(bytes, format4.start);
  throw new Error(`${fontName} has no Unicode cmap subtable of format 4 or 12`);
}

// A format 12 subtable: groups of consecutive characters mapped to consecutive glyphs
function readFormat12(bytes: Buffer, start: number): Map<number, number> {
  const map = new Map<number, number>();
  const groups = bytes.readUInt32BE(start + 12);
  for (let group = 0; group < groups; group++) {
    const record = start + 16 + group * 12;
    const first = bytes.readUInt32BE(record);
    const last = bytes.readUInt32BE(record + 4);
    const firstGlyph = bytes.readUInt32BE(record + 8);
    for (let codePoint = first; codePoint <= last; codePoint++) map.set(codePoint, firstGlyph + codePoint - first);
  }
  return map;
}

// A format 4 subtable: segments of the Basic Multilingual Plane with a delta or an index into the glyph array
function readFormat4(bytes: Buffer, start: number): Map<number, number> {
  const map = new Map<number, number>();
  const segments = bytes.readUInt16BE(start + 6) / 2;
  const endCodes = start + 14;
  const startCodes = endCodes + segments * 2 + 2;
  const deltas = startCodes + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  for (let segment = 0; segment < segments; segment++) {
    const first = bytes.readUInt16BE(startCodes + segment * 2);
    const last = bytes.readUInt16BE(endCodes + segment * 2);
    const delta = bytes.readInt16BE(deltas + segment * 2);
    const rangeOffsetAt = rangeOffsets + segment * 2;
    const rangeOffset = bytes.readUInt16BE(rangeOffsetAt);
    for (let codePoint = first; codePoint <= last && codePoint !== 0xffff; codePoint++) {
      const glyph = format4Glyph(bytes, codePoint, first, delta, rangeOffset, rangeOffsetAt);
      if (glyph !== 0) map.set(codePoint, glyph);
    }
  }
  return map;
}

// One character's glyph in a format 4 segment (0 means the font has none)
function format4Glyph(bytes: Buffer, codePoint: number, first: number, delta: number, rangeOffset: number, rangeOffsetAt: number): number {
  if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
  const glyphAt = rangeOffsetAt + rangeOffset + (codePoint - first) * 2;
  const glyph = bytes.readUInt16BE(glyphAt);
  return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
}
