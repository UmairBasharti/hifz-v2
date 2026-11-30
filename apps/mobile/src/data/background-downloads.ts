// Downloads that keep going with the app in the background (ROADMAP F9, owner 2026-11-29: "every download should work
// in the background"). Each download says when it starts, how far it has got, and when it ends; while any runs, Android
// shows "HifzAI is downloading" with what and how far (DownloadService in our module), which keeps the app working with
// the screen closed, and the notification goes when the last one ends
import { TajweedSdk } from 'tajweed-sdk';
import { t } from '../i18n';

// The notification changes at most once a second, so a fast download does not flood it
const UPDATE_EVERY_MS = 1000;

type Running = { label: string; share: number | null };

const running = new Map<string, Running>();
let shown = false;
let lastUpdateAt = 0;

// A download started: its id (the same at its end) and the few words the notification shows for it
export function downloadStarted(id: string, label: string): void {
  if (running.has(id)) return;
  running.set(id, { label, share: null });
  refresh(true);
}

// How far a download has got, from 0 to 1
export function downloadProgress(id: string, share: number): void {
  const entry = running.get(id);
  if (entry === undefined) return;
  entry.share = Math.min(1, Math.max(0, share));
  refresh(false);
}

// A download finished, failed or was stopped
export function downloadEnded(id: string): void {
  if (!running.delete(id)) return;
  refresh(true);
}

// Shows, updates or hides the notification for the downloads running now: one download by its name and share, several
// by their count and their average share
function refresh(force: boolean): void {
  if (running.size === 0) {
    if (shown) safely(() => TajweedSdk.hideDownloads());
    shown = false;
    return;
  }
  const now = Date.now();
  if (!force && now - lastUpdateAt < UPDATE_EVERY_MS) return;
  lastUpdateAt = now;
  const entries = [...running.values()];
  const text = entries.length === 1 ? (entries[0]?.label ?? '') : t('downloads.notifyMany', { count: entries.length });
  const shares = entries.map((entry) => entry.share).filter((share): share is number => share !== null);
  const percent = shares.length === entries.length ? Math.round((shares.reduce((sum, share) => sum + share, 0) / shares.length) * 100) : -1;
  safely(() => TajweedSdk.showDownloads(t('downloads.notifyTitle'), text, percent));
  shown = true;
}

// Calls the module, logging a failure: the download itself goes on without the notification
function safely(call: () => void): void {
  try {
    call();
  } catch (error) {
    console.warn(`The downloads notification failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
