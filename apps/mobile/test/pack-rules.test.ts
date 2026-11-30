// The juz pack rules (#23–#25): what a failed download means, the space it needs, folder names, and what a resumed
// download still fetches; and, on the built index, that every pack has its own version
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bytesStillNeeded, downloadProblemOf, juzFolder, juzOfFolder, SPACE_MARGIN_BYTES, spaceNeededFor } from '../src/data/pack-rules.ts';
import type { JuzInfo, PackFile } from '../src/data/quran.ts';

const GENERATED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/generated');

test('a failed download is told apart: storage full, a server error, or a dropped connection', () => {
  assert.equal(downloadProblemOf('java.io.IOException: write failed: ENOSPC (No space left on device)'), 'storage');
  assert.equal(downloadProblemOf('Unable to download a file: response has status: 404'), 'server');
  assert.equal(downloadProblemOf('Unable to download a file: response has status: 503'), 'server');
  assert.equal(downloadProblemOf('java.net.SocketTimeoutException: timeout'), 'connection');
  assert.equal(downloadProblemOf('Unable to resolve host "example.supabase.co"'), 'connection');
});

test('a download needs its own size plus a margin of free space', () => {
  assert.equal(spaceNeededFor(7_000_000), 7_000_000 + SPACE_MARGIN_BYTES);
});

test('pack folders are juz-01 to juz-30, and only those names are juz folders', () => {
  assert.equal(juzFolder(1), 'juz-01');
  assert.equal(juzFolder(30), 'juz-30');
  assert.equal(juzOfFolder('juz-07'), 7);
  assert.equal(juzOfFolder('installed.json'), null);
  assert.equal(juzOfFolder('juz-7'), null);
});

test('a resumed download fetches only the files not on the phone', () => {
  const files: PackFile[] = [
    { name: 'text.json', bytes: 400, sha256: 'a' },
    { name: 'qcf2-p22.ttf', bytes: 300, sha256: 'b' },
    { name: 'qcf2-p23.ttf', bytes: 200, sha256: 'c' },
  ];
  assert.equal(bytesStillNeeded(files, () => false), 900);
  assert.equal(bytesStillNeeded(files, (file) => file.name !== 'text.json'), 400);
  assert.equal(bytesStillNeeded(files, () => true), 0);
});

test('every juz pack in the built index has a version of its own, and the built-in juz has none', () => {
  const indexPath = path.join(GENERATED, 'quran-index.json');
  if (!fs.existsSync(indexPath)) throw new Error(`Missing ${indexPath}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  const juzs = (JSON.parse(fs.readFileSync(indexPath, 'utf8')) as { juzs: JuzInfo[] }).juzs;
  assert.equal(juzs.length, 30);
  for (const juz of juzs) {
    if (juz.builtIn) assert.equal(juz.version, '', `juz ${juz.juz}`);
    else assert.match(juz.version, /^[0-9a-f]{12}$/, `juz ${juz.juz}`);
  }
});
