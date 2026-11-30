// Lets the qari's player jump inside a whole-surah MP3 (owner's phone check, 2026-11-29: with al-Minshawi with
// children, "Repeat each ayah" never repeated and a tapped word did not move him). quran.com's whole-surah files are
// constant-bitrate MP3s with no seek table, which Android's player (ExoPlayer, inside expo-audio) treats as unseekable
// unless constant-bitrate seeking is on; expo-audio builds its player without it. This edits expo-audio's one line that
// builds the player for such files, once, after every install (the root package.json's postinstall), and says so when
// expo-audio has changed and the line is no longer there. Run by hand: node apps/mobile/scripts/patch-expo-audio.mts
// Expo links expo-audio as a prebuilt library by default, which would ignore this edit: apps/mobile/package.json lists it
// under expo.autolinking.android.buildFromSource, so Gradle compiles it from these sources
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'node_modules', 'expo-audio', 'android', 'src', 'main', 'java', 'expo', 'modules', 'audio', 'AudioModule.kt');
const MARKER = '// HifzAI: constant-bitrate seeking for whole-surah MP3s';
const IMPORT_AFTER = 'import androidx.media3.exoplayer.source.ProgressiveMediaSource';
const IMPORT_LINE = 'import androidx.media3.extractor.DefaultExtractorsFactory';
const FACTORY_BEFORE = 'CONTENT_TYPE_OTHER -> ProgressiveMediaSource.Factory(factory)';
const FACTORY_AFTER = `CONTENT_TYPE_OTHER -> ProgressiveMediaSource.Factory(factory, DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true)) ${MARKER}`;

// Applies the edit unless it is already there; fails loudly when expo-audio no longer has the lines it changes
function patchExpoAudio(): void {
  if (!existsSync(MODULE_FILE)) {
    console.log(`patch-expo-audio: ${MODULE_FILE} is not there (expo-audio not installed yet); nothing to do`);
    return;
  }
  const source = readFileSync(MODULE_FILE, 'utf8');
  if (source.includes(MARKER)) {
    console.log('patch-expo-audio: already applied');
    return;
  }
  if (!source.includes(IMPORT_AFTER) || !source.includes(FACTORY_BEFORE)) {
    throw new Error(`patch-expo-audio: expo-audio changed (AudioModule.kt no longer has "${FACTORY_BEFORE}"); update this script so whole-surah qaris can still jump to an ayah`);
  }
  const patched = source.replace(IMPORT_AFTER, `${IMPORT_AFTER}\n${IMPORT_LINE}`).replace(FACTORY_BEFORE, FACTORY_AFTER);
  writeFileSync(MODULE_FILE, patched);
  console.log('patch-expo-audio: applied (constant-bitrate seeking for MP3s without a seek table)');
}

patchExpoAudio();
