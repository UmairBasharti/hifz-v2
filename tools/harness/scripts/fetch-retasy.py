# Fetches a sample of the RetaSy Quranic Audio Dataset (crowdsourced phone recitations, mostly non-Arabic speakers,
# labelled correct / in_correct by annotators) for measuring the engine on voices other than the owner's. Only clips
# whose text is exactly one whole ayah are kept, matched to our ayah keys. The dataset card states no licence, so the
# clips are for internal measurement only: kept in recordings/retasy (git-ignored), never redistributed, never used for
# training. Run from tools/harness: python -I scripts/fetch-retasy.py [per_label]
import json
import os
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, 'recordings', 'retasy')
API = 'https://datasets-server.huggingface.co/filter'
DATASET = 'RetaSy/quranic_audio_dataset'
PAGE = 100


def skeleton(text):
    # Letters only: no diacritics, Quranic marks or tatweel; hamza seats, alif forms and taa marbuta folded together,
    # so the dataset's script and our Uthmani text compare by their letters
    folded = {'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ی': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه', 'ک': 'ك', 'ۀ': 'ه'}
    letters = []
    for character in text:
        if unicodedata.category(character).startswith('M') or character in 'ـۜۛۚۗۖۙۘ۩۞':
            continue
        character = folded.get(character, character)
        if 'ء' <= character <= 'ي':
            letters.append(character)
    joined = ''.join(letters)
    return joined.replace('ا', '').replace('ء', '').replace('ي', '').replace('و', '')


def ayah_index():
    text = json.load(open(os.path.join(ROOT, 'packages', 'quran-data', 'generated', 'quran-text.json'), encoding='utf-8'))
    index = {}
    for surah in text['surahs']:
        for ayah in surah['ayahs']:
            words = ' '.join(word['textUthmani'] for word in ayah['words'])
            index.setdefault(skeleton(words), []).append(ayah['key'])
    return index


def fetch_rows(label, wanted):
    rows = []
    offset = 0
    while len(rows) < wanted:
        query = urllib.parse.urlencode({'dataset': DATASET, 'config': 'default', 'split': 'train', 'where': f'"final_label"=\'{label}\'', 'offset': offset, 'length': PAGE})
        with urllib.request.urlopen(f'{API}?{query}', timeout=60) as response:
            page = json.load(response)
        batch = page.get('rows', [])
        if not batch:
            break
        rows.extend(batch)
        offset += PAGE
        time.sleep(0.5)
    return rows


def main(per_label):
    os.makedirs(OUT, exist_ok=True)
    index = ayah_index()
    manifest = []
    for label in ('correct', 'in_correct'):
        kept = 0
        for item in fetch_rows(label, 1000):
            row = item['row']
            keys = index.get(skeleton(row['Aya']), [])
            if len(keys) != 1 or kept >= per_label:
                continue
            name = f"retasy-{label}-{item['row_idx']}"
            path = os.path.join(OUT, name + '.wav')
            if not os.path.exists(path):
                urllib.request.urlretrieve(row['audio'][0]['src'], path)
            manifest.append({'run': name, 'ayah': keys[0], 'label': label, 'country': row['reciter_country'], 'gender': row['reciter_gender'], 'durationMs': row['duration_ms']})
            kept += 1
        print(f'{label}: kept {kept}')
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8'), indent=1)
    print(f'{len(manifest)} clips in {OUT}')


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 120)
