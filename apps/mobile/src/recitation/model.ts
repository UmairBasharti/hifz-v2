// The model, prepared once per app run: download (first time only), open, calibration, vocabulary and reference units
import { buildVocabulary, readCalibration } from '@hifzai/engine';
import type { Calibration, Vocabulary } from '@hifzai/engine';
import { useSyncExternalStore } from 'react';
import { errorCode, TajweedSdk } from 'tajweed-sdk';
import type { ModelInfo, ModelPhase } from 'tajweed-sdk';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { downloadEnded, downloadProgress, downloadStarted } from '../data/background-downloads';

export type ModelState =
  | { status: 'idle' }
  // phase: checking what is on the phone, downloading (progress 0–1 counts real bytes), or opening
  | { status: 'preparing'; phase: ModelPhase; progress: number; detail: string }
  | { status: 'ready'; info: ModelInfo; vocabulary: Vocabulary; calibration: Calibration }
  // code: the SDK's stable error code (needs_connection, download_failed, …), or null
  | { status: 'failed'; error: string; code: string | null };

// What to do for each failure, by the SDK's stable error code (#27). Every other code gets FALLBACK_WORDS
const ERROR_WORDS: Record<string, PlainKey> = {
  needs_connection: 'model.needsConnection',
  download_failed: 'model.downloadStopped',
  storage_full: 'model.storageFull',
  storage_failed: 'model.storageFailed',
  network_not_permitted: 'model.networkNotPermitted',
  model_unavailable: 'model.unavailable',
  invalid_key: 'model.updateApp',
  sdk_too_old: 'model.updateApp',
  server_rejected: 'model.updateApp',
  model_incompatible: 'model.updateApp',
  checksum_mismatch: 'model.damaged',
  signature_invalid: 'model.damaged',
  model_invalid: 'model.damaged',
  client_exists: 'model.clientExists',
};
const FALLBACK_WORDS: PlainKey = 'model.failed';
// Opening takes a second or two; longer means the SDK is fetching a new model build inside its open, which it reports
// no progress for (after an SDK update, or a new build served on mobile data, #53). The label then says so
const SLOW_OPEN_MS = 8000;

let state: ModelState = { status: 'idle' };
const listeners = new Set<() => void>();

// Replaces the state and tells every screen; while the model downloads, the downloads notification shows how far
function setState(next: ModelState): void {
  state = next;
  if (next.status === 'preparing' && next.phase === 'downloading') {
    downloadStarted('model', t('downloads.notifyModel'));
    downloadProgress('model', next.progress);
  } else {
    downloadEnded('model');
  }
  listeners.forEach((listener) => listener());
}

// The current model state, re-rendering the screen when it changes
export function useModelState(): ModelState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

// The ready model, or an error if it is not prepared yet
export function readyModel(): Extract<ModelState, { status: 'ready' }> {
  if (state.status !== 'ready') throw new Error('Prepare the model first');
  return state;
}

// Opens the model (downloading it first only when it is not on the phone), then loads the calibration and the
// reference units; safe to call again. The label says "Downloading" only for real bytes: a model already on the phone
// is checked and opened, never shown as a download (#21). It downloads on any connection, Wi-Fi or mobile data (owner,
// 2026-11-29)
export async function prepareModel(): Promise<void> {
  if (state.status === 'preparing' || state.status === 'ready') return;
  setState({ status: 'preparing', phase: 'checking', progress: 0, detail: t('model.checking') });
  let slowOpen: ReturnType<typeof setTimeout> | null = null;
  const progress = TajweedSdk.addListener('onModelProgress', ({ phase, done, total }) => {
    setState(preparingState(phase, done, total));
    if (phase === 'opening' && slowOpen === null) slowOpen = setTimeout(noteSlowOpen, SLOW_OPEN_MS);
  });
  try {
    const info = await TajweedSdk.prepareModel({ unmeteredOnly: false });
    if (!info.referenceAvailable) throw new Error('This model build ships no reference units; the app needs them');
    if (!info.referenceDownloaded) {
      setState({ status: 'preparing', phase: 'downloading', progress: 1, detail: t('model.downloadingReference') });
      await TajweedSdk.fetchReference();
    }
    const calibrationJson = TajweedSdk.getCalibrationJson();
    if (calibrationJson === null) throw new Error('This model build ships no calibration');
    setState({ status: 'ready', info, vocabulary: buildVocabulary(info.tokenNames), calibration: readCalibration(JSON.parse(calibrationJson)) });
  } catch (error) {
    // The learner sees what to do; the SDK's code, message and fix go to the log for the developer (AGENTS.md style
    // rule 4)
    const detail = error instanceof Error ? error.message : String(error);
    const code = errorCode(error);
    console.warn(`Preparing the speech model failed (${code ?? 'no code'}): ${detail}`);
    setState({ status: 'failed', error: t((code === null ? undefined : ERROR_WORDS[code]) ?? FALLBACK_WORDS), code });
  } finally {
    progress.remove();
    if (slowOpen !== null) clearTimeout(slowOpen);
  }
}

// True when the model failed only for want of a connection, so trying again later may simply work
export function failedForConnection(model: ModelState): boolean {
  return model.status === 'failed' && (model.code === 'needs_connection' || model.code === 'download_failed');
}

// Still opening after SLOW_OPEN_MS: the label says a first start after an update takes longer
function noteSlowOpen(): void {
  if (state.status !== 'preparing' || state.phase !== 'opening') return;
  setState({ ...state, detail: t('model.openingSlow') });
}

// The preparing state for one progress event, with its label
function preparingState(phase: ModelPhase, done: number, total: number): ModelState {
  if (phase === 'checking') return { status: 'preparing', phase, progress: 0, detail: t('model.checking') };
  if (phase === 'opening') return { status: 'preparing', phase, progress: 1, detail: t('model.opening') };
  const share = total > 0 ? done / total : 0;
  return { status: 'preparing', phase, progress: share, detail: t('model.downloading', { percent: Math.round(share * 100), total: Math.round(total / 1_048_576) }) };
}
