// Saved settings (#26): an older saved form is upgraded, every value is checked, and only what the learner chose is
// kept, so a changed default reaches everyone who never chose otherwise
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, fromVersion1, readSavedSettings, SETTINGS_VERSION, settingsFrom } from '../src/recitation/settings-schema.ts';

test('version 1 saved every setting: values equal to its defaults count as never chosen', () => {
  // Every setting version 1 had, as it saved them (later settings, such as modelWifiOnly, did not exist yet)
  const version1 = { strictness: 'strict', tempo: 'auto', keepReplay: true, vibration: true, hideAyahNumbers: false, theme: 'system', mushafStyle: 'indopak', reciter: 2, listenSpeed: 1, listenRepeats: 1, onboarded: true };
  const saved = readSavedSettings(fromVersion1(version1));
  assert.equal(saved.version, SETTINGS_VERSION);
  assert.deepEqual(saved.chosen, { strictness: 'strict', mushafStyle: 'indopak', onboarded: true });
});

test('a setting never chosen follows the default, so a new default reaches it', () => {
  const settings = settingsFrom(readSavedSettings({ version: SETTINGS_VERSION, chosen: { theme: 'dark' } }).chosen);
  assert.equal(settings.theme, 'dark');
  assert.equal(settings.strictness, DEFAULT_SETTINGS.strictness);
  assert.equal(settings.keepReplay, DEFAULT_SETTINGS.keepReplay);
});

test('values a setting cannot take, and unknown settings, are dropped', () => {
  const chosen = readSavedSettings({
    version: SETTINGS_VERSION,
    chosen: { strictness: 'very strict', tempo: 'hadr', vibration: 'yes', reciter: 999, listenSpeed: 1.25, listenRepeats: 7, colour: 'green' },
  }).chosen;
  assert.deepEqual(chosen, { tempo: 'hadr', listenSpeed: 1.25 });
});

test('something unreadable counts as nothing chosen', () => {
  assert.deepEqual(readSavedSettings(null).chosen, {});
  assert.deepEqual(readSavedSettings('broken').chosen, {});
  assert.deepEqual(readSavedSettings({ version: 2 }).chosen, {});
  assert.equal(fromVersion1([1, 2]), null);
});
