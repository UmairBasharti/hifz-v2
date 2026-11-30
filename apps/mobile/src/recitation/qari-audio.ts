// A qari's recitation from quran.com (owner decision O19, 2026-11-29: every recitation quran.com offers, used now, its
// licence settled before release): each surah's per-ayah files and word times, or for a qari who comes as one file per
// surah that file with each ayah's span, streamed, or saved on the phone with Download so Listen plays without the
// internet (B4). A saved surah is the qari's files byte for byte and the times as quran.com sent them, in the app's own
// folder; nothing is ever uploaded
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { downloadEnded, downloadProgress, downloadStarted } from '../data/background-downloads';
import { surahInfo } from '../data/quran';
import { t } from '../i18n';

const TIMINGS_API = 'https://api.quran.com/api/v4/recitations';
const AUDIO_HOST = 'https://verses.quran.com/';
const SAVED_ROOT = new Directory(Paths.document, 'recitations');
const TIMINGS_FILE = 'timings.json';
// Written last, once every ayah's file is saved: a surah without it is not used offline
const COMPLETE_MARKER = 'complete.json';

// One ayah's audio as quran.com's API gives it: segments are [index, word, start ms, end ms] from the ayah's start, and
// the duration is in whole seconds. For a qari who comes as one file per surah, url is that file and fromMs / toMs are
// the ayah's span in it
export type ApiAyahAudio = { verse_key: string; url: string; duration: number; segments: number[][]; fromMs?: number; toMs?: number };

// What a qari needs to be found: his quran.com id, and whether he comes as one file per surah
type QariSource = { id: number; wholeSurah?: boolean };

// One ayah's place in a surah's file as quran.com's newer API gives it: segments are [word, start ms, end ms], some
// from the file's start and some from the ayah's
type SurahFileTiming = { verse_key: string; timestamp_from: number; timestamp_to: number; segments?: number[][] };

const SURAH_FILES_API = 'https://api.qurancdn.com/api/qdc/audio/reciters';

// Thrown when a qari has no recording of a surah (the children's recitation covers only some surahs)
export class NotForThisSurah extends Error {}

// Where a surah's download stands for one qari
export type SavedState = { state: 'none' } | { state: 'saved' } | { state: 'downloading'; done: number; total: number } | { state: 'failed' };

const states = new Map<string, SavedState>();
const listeners = new Set<() => void>();
let revision = 0;
// Each surah's timings once fetched in this run of the app, per qari
const fetchedTimings = new Map<string, Promise<ApiAyahAudio[]>>();

// The full address of an ayah's file: quran.com gives most as paths on its audio host, some as addresses of another
// host (//mirrors.quranicaudio.com/…), and a saved file is already a file:// address
export function audioUrl(url: string): string {
  if (url.startsWith('//')) return `https:${url}`;
  if (/^[a-z]+:\/\//i.test(url)) return url;
  return AUDIO_HOST + url;
}

// A surah's per-ayah audio and word times for one qari: from the phone when the surah is saved (each file then a local
// address), otherwise from quran.com (fetched once per run of the app)
export async function surahTimings(qari: QariSource, surah: number): Promise<ApiAyahAudio[]> {
  const saved = await readSaved(qari.id, surah);
  if (saved !== null) return saved;
  const cacheKey = keyOf(qari.id, surah);
  let pending = fetchedTimings.get(cacheKey);
  if (pending === undefined) {
    pending = fetchTimings(qari, surah);
    fetchedTimings.set(cacheKey, pending);
    pending.catch(() => fetchedTimings.delete(cacheKey));
  }
  return pending;
}

// Fetches a surah's audio list: a file per ayah, or the surah's one file with each ayah's span in it
function fetchTimings(qari: QariSource, surah: number): Promise<ApiAyahAudio[]> {
  return qari.wholeSurah === true ? fetchSurahFile(qari.id, surah) : fetchAyahFiles(qari.id, surah);
}

// A surah's per-ayah audio list (all its ayahs fit one page of 300)
async function fetchAyahFiles(reciterId: number, surah: number): Promise<ApiAyahAudio[]> {
  const response = await fetch(`${TIMINGS_API}/${reciterId}/by_chapter/${surah}?per_page=300&fields=segments,duration`);
  if (!response.ok) throw new Error(`quran.com answered ${response.status} for qari ${reciterId}, surah ${surah}`);
  const body = (await response.json()) as { audio_files?: ApiAyahAudio[] };
  if (body.audio_files === undefined || body.audio_files.length === 0) throw new NotForThisSurah(`quran.com sent no audio for qari ${reciterId}, surah ${surah}`);
  return body.audio_files;
}

// A surah's one file with each ayah's span in it, as per-ayah entries that share the file
async function fetchSurahFile(reciterId: number, surah: number): Promise<ApiAyahAudio[]> {
  const response = await fetch(`${SURAH_FILES_API}/${reciterId}/audio_files?chapter=${surah}&segments=true`);
  if (!response.ok) throw new Error(`quran.com answered ${response.status} for qari ${reciterId}, surah ${surah}`);
  const body = (await response.json()) as { audio_files?: { audio_url: string; verse_timings?: SurahFileTiming[] }[] };
  const file = body.audio_files?.[0];
  if (file === undefined || file.verse_timings === undefined || file.verse_timings.length === 0) throw new NotForThisSurah(`quran.com has no recording of surah ${surah} by qari ${reciterId}`);
  return file.verse_timings.map((timing) => ({
    verse_key: timing.verse_key,
    url: file.audio_url,
    duration: Math.round((timing.timestamp_to - timing.timestamp_from) / 1000),
    segments: wordsFromAyahStart(timing),
    fromMs: timing.timestamp_from,
    toMs: timing.timestamp_to,
  }));
}

// An ayah's word times from its own start, in the per-ayah form [index, word, start, end]: a time before the ayah's
// start is already from it, a later one is from the file's start; only each word's first saying is kept (when children
// repeat after the qari the words stay shown), and times outside the ayah are dropped
function wordsFromAyahStart(timing: SurahFileTiming): number[][] {
  const span = timing.timestamp_to - timing.timestamp_from;
  const seen = new Set<number>();
  const words: number[][] = [];
  for (const [word = 0, start = 0, end] of timing.segments ?? []) {
    const from = start >= timing.timestamp_from ? start - timing.timestamp_from : start;
    const to = end === undefined ? from : end >= timing.timestamp_from ? end - timing.timestamp_from : end;
    if (seen.has(word) || from >= span) continue;
    seen.add(word);
    words.push([words.length, word, from, Math.min(Math.max(to, from), span)]);
  }
  return words;
}

// A saved surah's timings with each file's local address, or null when it is not fully saved (the player checks again
// after a download or a delete)
export function savedTimings(reciterId: number, surah: number): Promise<ApiAyahAudio[] | null> {
  return readSaved(reciterId, surah);
}

// Calls the listener whenever a saved recitation changes (downloaded or deleted); returns the way to stop
export function onSavedAudioChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// A saved surah's timings with each file's local address, or null when it is not fully saved
async function readSaved(reciterId: number, surah: number): Promise<ApiAyahAudio[] | null> {
  const directory = surahDirectory(reciterId, surah);
  if (!new File(directory, COMPLETE_MARKER).exists) return null;
  try {
    const timings = JSON.parse(await new File(directory, TIMINGS_FILE).text()) as ApiAyahAudio[];
    return timings.map((audio) => ({ ...audio, url: new File(directory, fileNameOf(audio)).uri }));
  } catch (error) {
    console.warn(`Reading the saved recitation of qari ${reciterId}, surah ${surah} failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

// Saves a surah for one qari: its word times, then every ayah's file (files already saved are kept, so a download cut
// short carries on), then the marker that makes it count. Progress and the end are told through useSavedSurah
export async function downloadSurah(qari: QariSource, surah: number): Promise<void> {
  const key = keyOf(qari.id, surah);
  const current = savedStateOf(qari.id, surah);
  if (current.state === 'downloading' || current.state === 'saved') return;
  try {
    const timings = await fetchTimings(qari, surah);
    const directory = surahDirectory(qari.id, surah);
    directory.create({ intermediates: true, idempotent: true });
    const files = [...new Map(timings.map((audio) => [fileNameOf(audio), audio])).values()];
    setState(key, { state: 'downloading', done: 0, total: files.length });
    downloadStarted(`qari:${key}`, t('downloads.notifyRecitation', { surah: surahInfo(surah)?.nameSimple ?? String(surah) }));
    for (let index = 0; index < files.length; index++) {
      await saveFile(directory, files[index] as ApiAyahAudio);
      setState(key, { state: 'downloading', done: index + 1, total: files.length });
      downloadProgress(`qari:${key}`, (index + 1) / files.length);
    }
    new File(directory, TIMINGS_FILE).writeSync(JSON.stringify(timings));
    new File(directory, COMPLETE_MARKER).writeSync(JSON.stringify({ reciterId: qari.id, surah, files: files.length }));
    setState(key, { state: 'saved' });
  } catch (error) {
    console.warn(`Saving the recitation of qari ${qari.id}, surah ${surah} failed: ${error instanceof Error ? error.message : String(error)}`);
    setState(key, { state: 'failed' });
  } finally {
    downloadEnded(`qari:${key}`);
  }
}

// One file (an ayah's, or the surah's), unless it is already saved
async function saveFile(directory: Directory, audio: ApiAyahAudio): Promise<void> {
  const target = new File(directory, fileNameOf(audio));
  if (target.exists && target.size > 0) return;
  await File.downloadFileAsync(audioUrl(audio.url), target, { idempotent: true });
}

// Deletes a saved surah of one qari
export function deleteSavedSurah(reciterId: number, surah: number): void {
  const directory = surahDirectory(reciterId, surah);
  if (directory.exists) directory.delete();
  setState(keyOf(reciterId, surah), { state: 'none' });
}

// Deletes every saved recitation
export function deleteAllSaved(): void {
  if (SAVED_ROOT.exists) SAVED_ROOT.delete();
  states.clear();
  revision += 1;
  listeners.forEach((listener) => listener());
}

// How many bytes the saved recitations take on the phone
export function savedAudioBytes(): number {
  return SAVED_ROOT.exists ? bytesIn(SAVED_ROOT) : 0;
}

// The bytes of every file under a folder
function bytesIn(directory: Directory): number {
  let total = 0;
  for (const entry of directory.list()) total += entry instanceof File ? entry.size : bytesIn(entry);
  return total;
}

// Where a surah's download stands for a qari, re-rendering the screen when it changes
export function useSavedSurah(reciterId: number, surah: number): SavedState {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => states.get(keyOf(reciterId, surah)),
  );
  return savedStateOf(reciterId, surah);
}

// The state as last told, or what the phone holds (a saved surah has its marker)
function savedStateOf(reciterId: number, surah: number): SavedState {
  const told = states.get(keyOf(reciterId, surah));
  if (told !== undefined) return told;
  return new File(surahDirectory(reciterId, surah), COMPLETE_MARKER).exists ? { state: 'saved' } : { state: 'none' };
}

// Changes one surah's state and tells the screens
function setState(key: string, state: SavedState): void {
  states.set(key, state);
  revision += 1;
  listeners.forEach((listener) => listener());
}

// The folder of one qari's saved surah
function surahDirectory(reciterId: number, surah: number): Directory {
  return new Directory(SAVED_ROOT, String(reciterId), String(surah));
}

// The saved file of an ayah: its own (from its key, "2:255" → 255.mp3), or the surah's one file
function fileNameOf(audio: ApiAyahAudio): string {
  if (audio.fromMs !== undefined) return 'surah.mp3';
  return `${audio.verse_key.split(':')[1] ?? '0'}.mp3`;
}

// The key of one qari's surah
function keyOf(reciterId: number, surah: number): string {
  return `${reciterId}:${surah}`;
}

// One qari's saved surah and the bytes it takes, for the Downloads screen
export type SavedRecitation = { reciterId: number; surah: number; bytes: number };

// Every fully saved surah of every qari, qari by qari, surahs in order
export function savedRecitations(): SavedRecitation[] {
  if (!SAVED_ROOT.exists) return [];
  const saved: SavedRecitation[] = [];
  for (const qariEntry of SAVED_ROOT.list()) {
    if (qariEntry instanceof Directory) saved.push(...savedSurahsIn(qariEntry));
  }
  return saved;
}

// The fully saved surahs in one qari's folder (a surah still downloading has no marker yet)
function savedSurahsIn(qariDirectory: Directory): SavedRecitation[] {
  const reciterId = Number(qariDirectory.name);
  const surahs: SavedRecitation[] = [];
  for (const surahEntry of qariDirectory.list()) {
    if (!(surahEntry instanceof Directory) || !new File(surahEntry, COMPLETE_MARKER).exists) continue;
    surahs.push({ reciterId, surah: Number(surahEntry.name), bytes: bytesIn(surahEntry) });
  }
  return surahs.sort((first, second) => first.surah - second.surah);
}

// Re-renders the screen whenever any saved recitation changes (downloaded or deleted)
export function useSavedAudioRevision(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => revision,
  );
}
