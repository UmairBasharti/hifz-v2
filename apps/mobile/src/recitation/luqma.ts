// The luqma (O4, ALIGNMENT_ENGINE §11.3): four words in a row needed help, so the word and the next one or two are
// recited for the learner while the microphone is muted (the take goes on with silence, so the model never hears the
// recording), and each word appears on the page as it is said (owner, 2026-11-27). Each word's clear recording plays in
// turn; a word whose recording cannot play (no internet) is shown for a moment instead. Then the microphone listens again
import { TajweedSdk } from 'tajweed-sdk';
import { playWordAudio, stopWordAudio } from './listen';

// How long a word stays alone on screen when its recording cannot play
const SHOW_WITHOUT_AUDIO_MS = 900;

// Mutes the microphone, shows and plays each word in turn (onWord shows it), then unmutes. Stops early, still unmuting,
// when isCurrent says the session has moved on (Stop, leaving the screen)
export async function playLuqma(wordKeys: string[], onWord: (wordKey: string) => void, isCurrent: () => boolean, micOn = true): Promise<void> {
  // With the session over (Strict's luqma ends it) the microphone is already off: only the words play
  if (micOn) TajweedSdk.pauseMic();
  try {
    for (const wordKey of wordKeys) {
      if (!isCurrent()) return;
      onWord(wordKey);
      await sayWord(wordKey, micOn);
    }
  } finally {
    if (micOn) TajweedSdk.resumeMic();
  }
}

// Stops a luqma's recording at once (the session stopped or the screen closed)
export function stopLuqma(): void {
  stopWordAudio();
}

// Plays one word's recording (alongside the muted microphone during a session), or waits a moment when it cannot play
async function sayWord(wordKey: string, alongsideMic: boolean): Promise<void> {
  try {
    await playWordAudio(wordKey, alongsideMic);
  } catch (error) {
    console.warn(`The luqma could not play ${wordKey}: ${error instanceof Error ? error.message : String(error)}`);
    await new Promise<void>((resolve) => setTimeout(resolve, SHOW_WITHOUT_AUDIO_MS));
  }
}
