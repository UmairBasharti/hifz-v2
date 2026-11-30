// The plain rules behind juz pack downloads (MUSHAF_DATA §8.2), kept apart from the phone's file system so the tests
// can run them: what went wrong with a download, how much space one needs, and how pack folders are named
import type { PackFile } from './quran';

// Why a juz is not usable, each with its own message on screen (#25):
// offline     the phone has no connection at all
// storage     the phone has too little free space
// server      the server answered, but not with the file (an error status)
// connection  the download stopped part-way (a weak or lost connection)
// unsafe      a downloaded file did not match the SHA-256 that ships in the app, so it was deleted (AGENTS.md rule 4)
// damaged     a file already on the phone no longer matches its SHA-256, so it was deleted before use (#24)
export type DownloadProblem = 'offline' | 'storage' | 'server' | 'connection' | 'unsafe' | 'damaged';

// Room kept free beyond a download's own size, so the phone never fills up completely
export const SPACE_MARGIN_BYTES = 20_000_000;

const FOLDER = /^juz-(\d{2})$/;

// The problem behind a failed download, from the error the phone's downloader gave: Android says "ENOSPC" or "No
// space left" when storage is full, and expo-file-system says "response has status: 404" when the server answered
// with an error. Anything else means the connection dropped
export function downloadProblemOf(message: string): DownloadProblem {
  if (/ENOSPC|no space left|not enough space|disk full/i.test(message)) return 'storage';
  if (/response has status:?\s*\d+/i.test(message)) return 'server';
  return 'connection';
}

// The free space a download of this many bytes needs
export function spaceNeededFor(bytes: number): number {
  return bytes + SPACE_MARGIN_BYTES;
}

// The bytes of a pack's files that are not on the phone yet (present answers whether a file is there with the right size)
export function bytesStillNeeded(files: PackFile[], present: (file: PackFile) => boolean): number {
  return files.reduce((total, file) => total + (present(file) ? 0 : file.bytes), 0);
}

// "juz-01" … "juz-30", as the build names the pack folders
export function juzFolder(juz: number): string {
  return `juz-${String(juz).padStart(2, '0')}`;
}

// The juz a folder name stands for, or null for a name that is not a juz folder
export function juzOfFolder(name: string): number | null {
  const match = FOLDER.exec(name);
  return match === null ? null : Number(match[1]);
}
