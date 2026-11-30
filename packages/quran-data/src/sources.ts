import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// One input of the data build, with its licence (MUSHAF_DATA §1.3: the build fails if a source has no licence)
export interface DataSource {
  id: string;
  path: string;
  licence: string;
  status: 'ok' | 'confirm-before-release';
  note: string;
  sha256: string;
  readAt: string;
}

// What the build knows about a source before reading it
export interface DataSourceDeclaration {
  id: string;
  path: string;
  licence: string;
  status: 'ok' | 'confirm-before-release';
  note: string;
}

// The inputs of the current build. The text comes from the quran.com API v4, whose terms now ask for a registered
// client, so it is fine for development and must be confirmed (or replaced by QUL downloads) before release
export function declareSources(textDataPath: string, referenceUnitsPath: string, modelInfoPath: string, calibrationPath: string): DataSourceDeclaration[] {
  return [
    {
      id: 'quran-api-text',
      path: textDataPath,
      licence: 'Quran Foundation API terms (api.quran.com v4), downloaded by fetch-quran-text in the shape HifzAI v1 cached as quran_data.json',
      status: 'confirm-before-release',
      note: 'The v4 API now requires an access token and client id. Register a client or switch to QUL downloads before release (MUSHAF_DATA §3).',
    },
    {
      id: 'quranlab-reference-units',
      path: referenceUnitsPath,
      licence: 'Quran-Lab No-Profit License 1.3 (NPL-1.3): ships with the TajweedFormer model; keep the licence file with anything distributed',
      status: 'ok',
      note: 'model.reference, written by `pnpm harness reference-check`. Tied to the model id and tokens_sha256.',
    },
    {
      id: 'quranlab-model-info',
      path: modelInfoPath,
      licence: 'Quran-Lab No-Profit License 1.3 (NPL-1.3): the model vocabulary and build identity',
      status: 'ok',
      note: 'Written by `pnpm harness model-info`.',
    },
    {
      id: 'quranlab-calibration',
      path: calibrationPath,
      licence: 'Quran-Lab No-Profit License 1.3 (NPL-1.3): calibration.json as shipped with the model',
      status: 'ok',
      note: 'Read here only for tokens_sha256, which keys the reference table. Written by `pnpm harness model-info`.',
    },
  ];
}

// The inputs of the app's bundled data (build-app-data): the built text, and the Madani v2 glyph layout and fonts. QUL
// lists no copyright information for the KFGQPC fonts or quran-common, so those are confirmed before release
export function declareAppSources(textPath: string, madaniV2Cache: string): DataSourceDeclaration[] {
  return [
    {
      id: 'quran-text',
      path: textPath,
      licence: 'Built by build-data from the sources in packages/quran-data/generated/sources.json',
      status: 'confirm-before-release',
      note: 'Word text and keys; inherits the quran-api-text terms.',
    },
    {
      id: 'qcf-v2-layout-and-page-fonts',
      path: path.join(madaniV2Cache, 'manifest.json'),
      licence: 'Glyph codes, pages, lines, juz ranges and sajdah numbers: Quran Foundation API terms (api.quran.com v4, mushaf=1). Page fonts: QCF v2 by the King Fahd Glorious Quran Printing Complex, under its free-use terms (no selling, no modifying), downloaded from QUL (qul.tarteel.ai/resources/font/249)',
      status: 'confirm-before-release',
      note: 'The manifest lists every cached file with its URL and SHA-256. Fonts: owner decision 2026-11-20, used unmodified in a free app and credited in About. Before release: register an API client or switch to the QUL layout download.',
    },
    {
      id: 'qul-quran-common-font',
      path: path.join(madaniV2Cache, 'fonts', 'quran-common.ttf'),
      licence: 'QUL font 459 (qul.tarteel.ai/resources/font/459): surah frame and Bismillah glyphs; QUL lists no copyright information',
      status: 'confirm-before-release',
      note: 'Ask QUL for its terms before release.',
    },
    {
      id: 'indopak15-layout-text-and-font',
      path: path.join(path.dirname(madaniV2Cache), 'indopak15', 'manifest.json'),
      licence: 'Indo-Pak 15-line layout (Qudratullah), word text, ruku, manzil, juz and places of revelation: Quran Foundation API terms (api.qurancdn.com qdc, mushaf 6). Font: QUL "Indopak Nastaleeq" ("AlQuran IndoPak by QuranWBW"; credits Al Qalam, Ghandhara, KFGQPC), made for QuranWBW and quran.com for Sadaqa-e-Jaria (free, non-commercial)',
      status: 'confirm-before-release',
      note: 'The Indo-Pak 15-line pages and lines (MUSHAF_DATA §6); its word text now only names the paras. The app\'s copy of the font adds one entry to its character map, the no-break space drawn by the font\'s own space glyph; no glyph changes (indopak-font.ts, owner 2026-11-28). Confirm the font terms with QUL, mentioning that entry, and register an API client, before release.',
    },
    {
      id: 'qul-indopak-script-text',
      path: path.join(path.dirname(madaniV2Cache), 'indopak13', 'script.json'),
      licence: 'QUL "Indopak Nastaleeq script - Word by Word" (resource 59): the Indo-Pak text of every word and ayah end, drawn by the Indopak Nastaleeq font above; QUL lists no copyright information (checked by the owner, 2026-11-28)',
      status: 'confirm-before-release',
      note: 'The text of all three Indo-Pak Mushafs (MUSHAF_DATA §6.3), used as QUL wrote it. Downloaded by the owner, cached by import-indopak13. Ask QUL for its terms before release.',
    },
    {
      id: 'qul-indopak13-qudratullah-layout',
      path: path.join(path.dirname(madaniV2Cache), 'indopak13', 'qudratullah', 'manifest.json'),
      licence: 'QUL "Indopak 13 lines layout(Qudratullah)" (resource 236) and the word ids of "Indopak Nastaleeq script - Word by Word" (resource 59): QUL lists no copyright information for either (checked by the owner, 2026-11-28). Only the pages and lines are used here; the text is qul-indopak-script-text',
      status: 'confirm-before-release',
      note: 'The Qudratullah 13-line pages (MUSHAF_DATA §6.1). Downloaded by the owner, imported by import-indopak13. Ask QUL for its terms before release.',
    },
    {
      id: 'qul-indopak13-taj-layout',
      path: path.join(path.dirname(madaniV2Cache), 'indopak13', 'taj', 'manifest.json'),
      licence: 'QUL "Indopak 13 lines layout(Taj company)" (resource 313) and the word ids of "Indopak Nastaleeq script - Word by Word" (resource 59): QUL lists no copyright information (checked by the owner, 2026-11-28). Only the pages and lines are used here; the text is qul-indopak-script-text',
      status: 'confirm-before-release',
      note: 'The Taj Company 13-line pages (MUSHAF_DATA §6.1). Downloaded by the owner, imported by import-indopak13. Ask QUL for its terms before release.',
    },
    {
      id: 'qul-header-surah-name-font',
      path: path.join(madaniV2Cache, 'fonts', 'header-surah-name.ttf'),
      licence: 'CC BY 4.0: Copyright (c) QUL, designed by Naveed Ahmad and Muath Ahmed Ibn-Hassan (stated in the font)',
      status: 'ok',
      note: 'Attribution is shown on the About screen.',
    },
    {
      id: 'kfgqpc-uthmanic-hafs-font',
      path: path.join(madaniV2Cache, 'fonts', 'UthmanicHafs1Ver18.ttf'),
      licence: 'KFGQPC Uthmanic Script HAFS (version 18) by the King Fahd Glorious Quran Printing Complex, under its free-use terms (no selling, no modifying), downloaded from QUL\'s CDN',
      status: 'confirm-before-release',
      note: 'The fallback font: Search previews, and any ayah drawn before its page fonts are ready. Byte for byte the copy HifzAI v1 shipped; credited in About. Confirm with the KFGQPC permission email.',
    },
  ];
}

// Quran Lab's tajweed phonetics, the source of each long vowel's madd class (lengthening.ts; owner decision 2026-11-30).
// NPL-1.2: free use, no attribution required, never charged for, and anything built from it is shared under NPL-1.2
// with its licence file kept beside it
export function declarePhoneticsSource(cacheDir: string): DataSourceDeclaration {
  return {
    id: 'quranlab-tajweed-phonetics',
    path: path.join(cacheDir, 'quran_phonetics.jsonl'),
    licence: 'Quran-Lab No-Profit License 1.2 (NPL-1.2), huggingface.co/datasets/Quran-Lab/quran-tajweed-phonetics: no charge for it or anything built from it, derivatives under NPL-1.2, keep the licence file (cache/quran-tajweed-phonetics/LICENSE) with anything distributed; no attribution required',
    status: 'ok',
    note: 'Hafs an Asim (tariq al-Shatibiyyah), phonemized at each ayah-end stop. Only the madd phones are read: their rule ids and allowed counts. Downloaded by hand into cache/quran-tajweed-phonetics (git-ignored).',
  };
}

// Reads each declared source's checksum, refusing a source with an empty licence
export function recordSources(declarations: DataSourceDeclaration[]): DataSource[] {
  return declarations.map((declaration) => {
    if (declaration.licence.trim().length === 0) {
      throw new Error(`Data source "${declaration.id}" has no licence entry; the build refuses unlicensed sources`);
    }
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(declaration.path)).digest('hex');
    return { ...declaration, sha256, readAt: new Date().toISOString() };
  });
}
