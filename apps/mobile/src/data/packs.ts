// Juz packs (MUSHAF_DATA §8.2, AGENTS.md rule 4). The app carries Juz ʿAmma; the other 29 juz are downloaded only from
// our own server, and every file is checked against the SHA-256 in the built-in index: while downloading (a file that
// differs is deleted and the download stops) and again before a downloaded juz is first used in each run of the app
// (a file that no longer matches is deleted and the juz is offered again, #24). A juz counts as on the phone only once
// all its files have passed, and a download that was cut off resumes from the files already checked.
// Each juz has its own version, the folder its files live in (quran-packs/<version>/juz-NN/, the same path as on the
// server). After an app update only a juz whose files changed has a new version; its old files move to the new folder
// and the download fetches only what changed, so an update never deletes every downloaded juz (#23)
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { TajweedSdk } from 'tajweed-sdk';
import { t } from '../i18n';
import { downloadEnded, downloadProgress as reportDownloadProgress, downloadStarted } from './background-downloads';
import { bytesStillNeeded, downloadProblemOf, juzFolder, juzOfFolder, spaceNeededFor } from './pack-rules';
import type { DownloadProblem } from './pack-rules';
import { addJuzText, allJuzs, isJuzLoaded, juzInfo, removeJuzText } from './quran';
import type { JuzInfo, JuzText, PackFile } from './quran';

export type { DownloadProblem } from './pack-rules';

// Where a juz stands on this phone. neededBytes: what a download still has to fetch (less than the pack's size when a
// cut-off download left some checked files)
export type PackStatus =
  | { state: 'built-in' }
  | { state: 'installed' }
  | { state: 'missing'; neededBytes: number }
  | { state: 'downloading'; doneBytes: number; totalBytes: number }
  | { state: 'failed'; problem: DownloadProblem; neededBytes: number };

// One tap's download of one or more juz (a long surah can span three), so its progress runs once from 0 to 100% over
// all of them instead of starting again at each juz (#25)
type DownloadJob = { juzs: number[]; doneBytes: number; totalBytes: number };

const PACKS_ROOT = new Directory(Paths.document, 'quran-packs');
const INSTALLED_MARKER = 'installed.json';
// A pack file not downloaded in this time is taken as stalled: a dropped or changed connection can leave a request
// waiting for ever (the owner's download sat at 39% for minutes after the phone moved from Wi-Fi to mobile data,
// 2026-11-29). The largest file is about 0.4 MB, under 20 s even on a slow connection
const FILE_STALL_MS = 45_000;
// After a connection problem a file is tried again on its own after each of these waits, so a connection that changes
// or comes back carries on by itself; only when every try fails is the learner asked to tap Try again
const RETRY_WAITS_MS = [2_000, 5_000, 10_000, 20_000, 30_000, 30_000];
const PARTIAL_SUFFIX = '.part';
const TEXT_FILE = 'text.json';
const FONT_FILE = /^qcf2-p(\d+)\.ttf$/;

let statuses: Record<number, PackStatus> = {};
const listeners = new Set<() => void>();
const jobs = new Set<DownloadJob>();
// Juz being read from the phone right now, so two screens asking at once share one read
const reading = new Map<number, Promise<boolean>>();

// At start: files of older pack versions move to their juz's current folder, then each juz's status is read (its
// marker is there, or how much is still to download)
export function scanInstalledPacks(): void {
  try {
    adoptOlderVersions();
  } catch (error) {
    // Tidying is never worth a failed start: a folder left over is tried again at the next start
    console.warn(`Tidying older juz packs failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  const found: Record<number, PackStatus> = {};
  for (const juz of allJuzs()) found[juz.juz] = juz.builtIn ? { state: 'built-in' } : statusOnPhone(juz);
  statuses = found;
  notify();
}

// A juz's status from what is in its folder
function statusOnPhone(juz: JuzInfo): PackStatus {
  if (new File(juzDirectory(juz), INSTALLED_MARKER).exists) return { state: 'installed' };
  return { state: 'missing', neededBytes: neededBytesOf(juz) };
}

// The bytes of a juz's files that are not in its folder yet
function neededBytesOf(juz: JuzInfo): number {
  const directory = juzDirectory(juz);
  if (!directory.exists) return juz.bytes;
  return bytesStillNeeded(juz.files, (file) => isFileThere(directory, file));
}

// True when a pack file is in the folder with its expected size (its SHA-256 is checked before use)
function isFileThere(directory: Directory, file: PackFile): boolean {
  const onPhone = new File(directory, file.name);
  return onPhone.exists && onPhone.size === file.bytes;
}

// Goes through every version folder: a juz under a version the app no longer uses gives its files to the juz's current
// folder; anything that is not a juz pack is deleted, and so are version folders left empty
function adoptOlderVersions(): void {
  if (!PACKS_ROOT.exists) return;
  for (const versionEntry of PACKS_ROOT.list()) {
    if (!(versionEntry instanceof Directory)) {
      versionEntry.delete();
      continue;
    }
    versionEntry.list().forEach((entry) => adoptJuzFolder(versionEntry.name, entry));
    if (versionEntry.list().length === 0) versionEntry.delete();
  }
}

// One entry of a version folder: kept when it is a juz pack of its current version; moved to that version when it is
// an older one (only when the current folder is not there yet); deleted otherwise
function adoptJuzFolder(version: string, entry: Directory | File): void {
  const juz = juzOfFolder(entry.name);
  const info = juz === null ? undefined : juzInfo(juz);
  if (info === undefined || info.builtIn || !(entry instanceof Directory)) {
    entry.delete();
    return;
  }
  if (info.version === version) return;
  const target = juzDirectory(info);
  if (!target.exists) moveMatchingFiles(entry, target, info.files);
  entry.delete();
}

// Moves the files whose name and size match the current pack. The marker stays behind, so the juz counts as on the
// phone only once its download has checked every file (and fetched what changed)
function moveMatchingFiles(from: Directory, to: Directory, files: PackFile[]): void {
  to.create({ intermediates: true, idempotent: true });
  for (const file of files) {
    if (isFileThere(from, file)) new File(from, file.name).moveSync(new File(to, file.name));
  }
}

// Every juz's status, re-rendering the screen when one changes
export function usePackStatuses(): Record<number, PackStatus> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => statuses,
  );
}

// One juz's status
export function packStatus(juz: number): PackStatus {
  return statuses[juz] ?? { state: 'missing', neededBytes: juzInfo(juz)?.bytes ?? 0 };
}

// True when a juz is on the phone (built in, or downloaded with every file checked)
export function isJuzOnPhone(juz: number): boolean {
  const state = packStatus(juz).state;
  return state === 'built-in' || state === 'installed';
}

// What a download of these juz still has to fetch, in bytes (what the Download button says)
export function bytesToDownload(juzs: number[]): number {
  return juzs.reduce((total, juz) => {
    const status = packStatus(juz);
    return total + (status.state === 'missing' || status.state === 'failed' ? status.neededBytes : 0);
  }, 0);
}

// How far the download of any of these juz has come, or null when none of them is downloading
export function downloadProgress(juzs: number[]): { doneBytes: number; totalBytes: number } | null {
  for (const job of jobs) {
    if (job.juzs.some((juz) => juzs.includes(juz))) return { doneBytes: job.doneBytes, totalBytes: job.totalBytes };
  }
  return null;
}

// The first problem among these juz, with what is still to download, or null when none failed
export function downloadFailure(juzs: number[]): { problem: DownloadProblem; neededBytes: number } | null {
  for (const juz of juzs) {
    const status = packStatus(juz);
    if (status.state === 'failed') return { problem: status.problem, neededBytes: bytesToDownload(juzs) };
  }
  return null;
}

// Reads the words of downloaded juz into the app the first time they are needed, after checking every file. False
// when one is not on the phone, or failed its check (it is then offered for download again)
export async function loadJuzs(juzs: number[]): Promise<boolean> {
  for (const juz of juzs) {
    if (isJuzLoaded(juz)) continue;
    if (packStatus(juz).state !== 'installed') return false;
    if (!(await loadOnce(juz))) return false;
  }
  return true;
}

// Reads one installed juz, sharing the read with any other screen asking for it at the same time
async function loadOnce(juz: number): Promise<boolean> {
  const read = reading.get(juz) ?? loadInstalledJuz(juz);
  reading.set(juz, read);
  try {
    return await read;
  } finally {
    reading.delete(juz);
  }
}

// Checks one downloaded juz's files against their SHA-256, then reads its text and points its pages at its font files
async function loadInstalledJuz(juz: number): Promise<boolean> {
  const info = juzInfo(juz);
  if (info === undefined) return false;
  const directory = juzDirectory(info);
  const damaged = await damagedFiles(directory, info.files);
  if (damaged.length > 0) {
    refuse(info, damaged);
    return false;
  }
  let text: JuzText;
  try {
    text = JSON.parse(await new File(directory, TEXT_FILE).text()) as JuzText;
  } catch (error) {
    console.warn(`Juz ${juz}'s text could not be read: ${error instanceof Error ? error.message : String(error)}`);
    refuse(info, [TEXT_FILE]);
    return false;
  }
  const fontFiles: Record<number, string> = {};
  for (const file of info.files) {
    const page = FONT_FILE.exec(file.name)?.[1];
    if (page !== undefined) fontFiles[Number(page)] = new File(directory, file.name).uri;
  }
  addJuzText(text, fontFiles);
  return true;
}

// The names of a juz's files that are missing or no longer match their SHA-256
async function damagedFiles(directory: Directory, files: PackFile[]): Promise<string[]> {
  const damaged: string[] = [];
  for (const file of files) {
    const onPhone = new File(directory, file.name);
    const intact = isFileThere(directory, file) && (await onPhone.digest('SHA-256')) === file.sha256;
    if (!intact) damaged.push(file.name);
  }
  return damaged;
}

// A downloaded juz that failed its check before use: its bad files and its marker are deleted, and it is offered for
// download again (only the deleted files are fetched)
function refuse(juz: JuzInfo, fileNames: string[]): void {
  console.warn(`Juz ${juz.juz} failed its check before use (${fileNames.join(', ')}), so those files were deleted`);
  const directory = juzDirectory(juz);
  for (const name of [...fileNames, INSTALLED_MARKER]) {
    const file = new File(directory, name);
    if (file.exists) file.delete();
  }
  setStatus(juz.juz, { state: 'failed', problem: 'damaged', neededBytes: neededBytesOf(juz) });
}

// Downloads several juz one after another as one job. Before it starts: no connection, or too little free space for
// what it needs, fails at once with that reason
export async function downloadJuzs(juzs: number[]): Promise<void> {
  const wanted = juzs.map(juzInfo).filter((info): info is JuzInfo => info !== undefined && canStartDownload(info.juz));
  if (wanted.length === 0) return;
  const job: DownloadJob = { juzs: wanted.map((info) => info.juz), doneBytes: 0, totalBytes: bytesToDownload(wanted.map((info) => info.juz)) };
  const problem = problemBeforeStart(job.totalBytes);
  if (problem !== null) {
    wanted.forEach((info) => setStatus(info.juz, { state: 'failed', problem, neededBytes: neededBytesOf(info) }));
    return;
  }
  jobs.add(job);
  downloadStarted(jobId(job), job.juzs.length === 1 ? t('downloads.notifyJuz', { juz: job.juzs[0] ?? 0 }) : t('downloads.notifyJuzs', { first: job.juzs[0] ?? 0, last: job.juzs[job.juzs.length - 1] ?? 0 }));
  try {
    await downloadInOrder(wanted, job);
  } finally {
    jobs.delete(job);
    downloadEnded(jobId(job));
    notify();
  }
}

// Downloads the juz of a job one after another, stopping at the first that fails
async function downloadInOrder(wanted: JuzInfo[], job: DownloadJob): Promise<void> {
  for (const info of wanted) {
    if (!(await downloadJuz(info, job))) return;
  }
}

// True for a pack that is neither on the phone nor downloading already
function canStartDownload(juz: number): boolean {
  const state = packStatus(juz).state;
  return state === 'missing' || state === 'failed';
}

// A reason not to start: no connection at all, or less free space than the download needs. When the phone cannot
// tell, the download starts and any problem shows when it happens
function problemBeforeStart(bytes: number): DownloadProblem | null {
  try {
    if (TajweedSdk.getConnection() === 'none') return 'offline';
    if (Paths.availableDiskSpace < spaceNeededFor(bytes)) return 'storage';
  } catch (error) {
    console.warn(`The connection or free space could not be read, downloading anyway: ${error instanceof Error ? error.message : String(error)}`);
  }
  return null;
}

// Downloads one juz's files, checking each against its fingerprint; files already there and correct are kept. True
// when the juz is on the phone afterwards
async function downloadJuz(info: JuzInfo, job: DownloadJob): Promise<boolean> {
  const directory = juzDirectory(info);
  directory.create({ intermediates: true, idempotent: true });
  const needed = info.files.filter((file) => !isFileThere(directory, file));
  const totalBytes = bytesStillNeeded(needed, () => false);
  let doneBytes = 0;
  setStatus(info.juz, { state: 'downloading', doneBytes, totalBytes });
  const countFile = (file: PackFile) => {
    doneBytes += file.bytes;
    job.doneBytes += file.bytes;
    setStatus(info.juz, { state: 'downloading', doneBytes, totalBytes });
  };
  try {
    await fetchJuzFiles(info, directory, needed, countFile);
    new File(directory, INSTALLED_MARKER).writeSync(JSON.stringify({ juz: info.juz, version: info.version, files: info.files.length }));
    setStatus(info.juz, { state: 'installed' });
    return true;
  } catch (error) {
    // The learner sees a plain sentence for the reason; the technical one goes to the log for the developer
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(`Juz ${info.juz} download failed: ${detail}`);
    const problem = error instanceof FingerprintError ? 'unsafe' : downloadProblemOf(detail);
    setStatus(info.juz, { state: 'failed', problem, neededBytes: neededBytesOf(info) });
    return false;
  }
}

// Fetches every file of a juz in order; onNeededFile runs after each one that was not on the phone before (the
// progress counts only those)
async function fetchJuzFiles(info: JuzInfo, directory: Directory, needed: PackFile[], onNeededFile: (file: PackFile) => void): Promise<void> {
  for (const file of info.files) {
    await fetchCheckedFile(info, directory, file);
    if (needed.includes(file)) onNeededFile(file);
  }
}

// A downloaded file whose SHA-256 is not the one shipped in the app (MUSHAF_DATA §8.2): it is removed, never used
class FingerprintError extends Error {}

// One pack file: kept if already there and correct, otherwise downloaded beside it, checked, then put in place
async function fetchCheckedFile(info: JuzInfo, directory: Directory, file: PackFile): Promise<void> {
  const target = new File(directory, file.name);
  if (target.exists && (await target.digest('SHA-256')) === file.sha256) return;
  const partial = await downloadWithRetries(`${packBaseUrl()}/${info.version}/${juzFolder(info.juz)}/${file.name}`, directory, file.name);
  const digest = await partial.digest('SHA-256');
  if (digest !== file.sha256) {
    partial.delete();
    throw new FingerprintError(`${file.name} did not match its fingerprint, so it was removed`);
  }
  if (target.exists) target.delete();
  partial.moveSync(target);
  removePartials(directory);
}

// Downloads one file beside its place, trying again on its own after a connection problem or a stall (RETRY_WAITS_MS).
// Each try writes its own file, so a stalled request that finishes late cannot write into a later try's file
async function downloadWithRetries(url: string, directory: Directory, name: string): Promise<File> {
  for (let attempt = 0; ; attempt++) {
    const partial = new File(directory, `${name}.${attempt}${PARTIAL_SUFFIX}`);
    if (partial.exists) partial.delete();
    try {
      await withStallLimit(File.downloadFileAsync(url, partial, { idempotent: true }), name);
      return partial;
    } catch (error) {
      const wait = RETRY_WAITS_MS[attempt];
      const detail = error instanceof Error ? error.message : String(error);
      if (wait === undefined || downloadProblemOf(detail) !== 'connection') throw error;
      console.warn(`Downloading ${name} failed (${detail}); trying again in ${wait / 1000} s`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

// A download that has not finished within FILE_STALL_MS fails as a connection problem
async function withStallLimit<T>(download: Promise<T>, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stalled = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} stalled: nothing arrived for ${FILE_STALL_MS / 1000} s`)), FILE_STALL_MS);
  });
  try {
    return await Promise.race([download, stalled]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// Deletes the files of earlier tries left in a juz's folder (a stalled request may still write one later; the next
// file's success clears it, and an unused one is never read)
function removePartials(directory: Directory): void {
  for (const entry of directory.list()) {
    if (entry instanceof File && entry.name.endsWith(PARTIAL_SUFFIX)) entry.delete();
  }
}

// Deletes a downloaded juz from the phone
export function deleteJuz(juz: number): void {
  const info = juzInfo(juz);
  const state = packStatus(juz).state;
  if (info === undefined || state === 'built-in' || state === 'downloading') return;
  const directory = juzDirectory(info);
  if (directory.exists) directory.delete();
  removeJuzText(juz);
  setStatus(juz, { state: 'missing', neededBytes: info.bytes });
}

// Deletes every downloaded juz (Juz ʿAmma stays: it is part of the app)
export function deleteAllPacks(): void {
  for (const juz of allJuzs()) deleteJuz(juz.juz);
}

// The space the downloaded juz take, in bytes
export function downloadedBytes(): number {
  return allJuzs().reduce((total, juz) => total + (packStatus(juz.juz).state === 'installed' ? juz.bytes : 0), 0);
}

// Changes one juz's status and tells the screens
function setStatus(juz: number, status: PackStatus): void {
  statuses = { ...statuses, [juz]: status };
  notify();
}

// Tells every screen that a status or a download's progress changed
function notify(): void {
  listeners.forEach((listener) => listener());
  for (const job of jobs) reportDownloadProgress(jobId(job), job.totalBytes > 0 ? job.doneBytes / job.totalBytes : 0);
}

// The id a download job has in the downloads notification
function jobId(job: DownloadJob): string {
  return `juz:${job.juzs.join('-')}`;
}

// The folder of one juz's pack in its current version
function juzDirectory(juz: JuzInfo): Directory {
  return new Directory(PACKS_ROOT, juz.version, juzFolder(juz.juz));
}

// The server the packs come from (app.json extra.packBaseUrl: our Supabase Storage bucket)
function packBaseUrl(): string {
  const url = Constants.expoConfig?.extra?.['packBaseUrl'];
  if (typeof url !== 'string') throw new Error('app.json has no extra.packBaseUrl');
  return url.replace(/\/+$/, '');
}

// "7.1 MB": a size as people read it
export function megabytes(bytes: number): string {
  return t('units.megabytes', { amount: (bytes / 1_000_000).toFixed(1) });
}
