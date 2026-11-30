// Translations in runs: in Urdu the emblems ﷺ and ﷻ are their own runs (drawn in the emblem font, as quran.com draws
// them); the small marks and other languages stay as they are
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translationRuns } from '../src/data/translation-text.ts';

test('in Urdu ﷺ and ﷻ are runs of their own, in their place (Jalandhari 73:1)', () => {
  assert.deepEqual(translationRuns('اے (محمدﷺ) جو کپڑے میں لپٹ رہے ہو', 'urdu'), [
    { text: 'اے (محمد', emblem: false },
    { text: 'ﷺ', emblem: true },
    { text: ') جو کپڑے میں لپٹ رہے ہو', emblem: false },
  ]);
  assert.deepEqual(translationRuns('اللہ ﷻ', 'Urdu').map((run) => run.emblem), [false, true]);
});

test('the small marks above a name and other languages are left as they are', () => {
  assert.deepEqual(translationRuns('موسیٰؑ نے کہا', 'urdu'), [{ text: 'موسیٰؑ نے کہا', emblem: false }]);
  assert.deepEqual(translationRuns('Muhammad ﷺ said', 'english'), [{ text: 'Muhammad ﷺ said', emblem: false }]);
});
