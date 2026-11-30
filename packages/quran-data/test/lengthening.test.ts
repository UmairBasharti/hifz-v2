// The madd table's join (MASTER_PLAN #70): long vowels of the reference paired in order with the dataset's madd phones,
// each with its class from the rule ids as Quran Lab's engine guide gives it
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinAyah, maddClassOf } from '../src/lengthening.ts';

// Ids as model 4.0 has them: aa 34, ii 35, uu 36
const LONG_VOWELS = new Set([34, 35, 36]);

// A madd phone with its rules and allowed counts
function madd(rules: string[], scoring: number[]) {
  return { kind: 'madd', rules, length: { scoring } };
}

test('a madd class comes from its rule ids, lāzim first, then muttaṣil, then free, else fixed2', () => {
  assert.equal(maddClassOf(['R187_LAZIM_MUTHAQQAL']), 'lazim');
  assert.equal(maddClassOf(['R187_R188_LAZIM']), 'lazim');
  assert.equal(maddClassOf(['R011_MUQATTAAT']), 'lazim');
  assert.equal(maddClassOf(['R185_MUTTASIL']), 'muttasil');
  assert.equal(maddClassOf(['R185_MUTTASIL_WAQF']), 'muttasil');
  assert.equal(maddClassOf(['R186_MUNFASIL']), 'free');
  assert.equal(maddClassOf(['EMIT', 'R189_AARED']), 'free');
  assert.equal(maddClassOf(['R184_SILAH_KUBRA']), 'free');
  assert.equal(maddClassOf(['R134_LAM_JALALA_ALIF', 'R180_TABEEI']), 'fixed2');
  assert.equal(maddClassOf([]), 'fixed2');
});

test("1:1's three long vowels pair with its three madd phones, as Quran Lab's engine vectors list them", () => {
  // ب i س م i | ل aa ه i | ر a ح م aa ن i | ر a ح ii م, word bars left out
  const units = [3, 32, 13, 25, 32, 24, 34, 27, 32, 11, 31, 7, 25, 34, 26, 32, 11, 31, 7, 35, 25];
  const phones = [{ kind: 'consonant' }, madd(['R134_LAM_JALALA_ALIF', 'R180_TABEEI'], [2]), { kind: 'vowel' }, madd(['EMIT', 'R180_TABEEI'], [2]), madd(['EMIT', 'R189_AARED'], [2, 3, 4, 5, 6])];
  assert.deepEqual(joinAyah(units, LONG_VOWELS, phones), [
    [6, 'fixed2', [2]],
    [13, 'fixed2', [2]],
    [19, 'free', [2, 3, 4, 5, 6]],
  ]);
});

test('an ayah whose long vowels and madd phones do not pair one to one gets no entries', () => {
  assert.equal(joinAyah([3, 34, 25], LONG_VOWELS, [madd(['R180_TABEEI'], [2]), madd(['R180_TABEEI'], [2])]), null);
  assert.deepEqual(joinAyah([3, 32, 25], LONG_VOWELS, []), []);
});
