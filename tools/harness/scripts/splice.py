# Joins a saved take with a stretch of another saved take (same model context), after a pause, as one take: a learner
# who goes back and says a word again. Writes out/runs/<name>.json and <name>.heads for `evaluate` (git-ignored, on
# this machine only). Modes: splice <name> <first> <second> <fromMs> <toMs>; cut <name> <run> <untilMs> (the learner
# stopped there); start <name> <run> <fromMs> (the learner began there). Run from tools/harness: python -I scripts/splice.py
import array
import json
import os
import sys

RUNS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'out', 'runs')
HEADS = ['log_probs', 'inter1_log_probs', 'timing_log_probs']
SETTLE_MS = 480
CHUNK_MS = 320


def load(run):
    record = json.load(open(os.path.join(RUNS, run + '.json'), encoding='utf-8'))
    index = json.load(open(os.path.join(RUNS, run + '.heads', 'index.json'), encoding='utf-8'))
    heads = {}
    for entry in index:
        if entry['name'] not in HEADS:
            continue
        values = array.array('f')
        with open(os.path.join(RUNS, run + '.heads', entry['file']), 'rb') as handle:
            values.frombytes(handle.read())
        heads[entry['name']] = (entry, values)
    return record, heads


def frames(entry, values, start_frame, end_frame):
    classes = entry['classes']
    return values[start_frame * classes:end_frame * classes]


def silence(entry, values, count):
    classes = entry['classes']
    last = values[(entry['frames'] - 1) * classes:entry['frames'] * classes]
    return last * count


def main(name, first_run, second_run, from_ms, to_ms, gap_ms=1200, tail_ms=2500):
    first, first_heads = load(first_run)
    second, second_heads = load(second_run)
    if first['context'] != second['context']:
        sys.exit('The two takes use different model contexts')
    first_end_ms = first_heads['log_probs'][0]['frames'] * first_heads['log_probs'][0]['frameMs']
    start_ms = first_end_ms + gap_ms
    shift = start_ms - from_ms
    moved = []
    for token in second['tokens']:
        if token['firstMs'] >= from_ms and token['lastMs'] <= to_ms:
            copy = dict(token)
            for key in ('firstMs', 'peakMs', 'lastMs'):
                if key in copy:
                    copy[key] = copy[key] + shift
            moved.append(copy)
    tokens = first['tokens'] + moved
    end_ms = start_ms + (to_ms - from_ms) + tail_ms
    end_ms = (end_ms // CHUNK_MS + 1) * CHUNK_MS
    records = [dict(record, isFinal=False) for record in first['chunkSettleRecords']]
    settled = records[-1]['settled'] if records else 0
    chunk_end = (records[-1]['endMs'] if records else 0) + CHUNK_MS
    while chunk_end <= end_ms:
        ready = sum(1 for token in tokens if token['lastMs'] + SETTLE_MS <= chunk_end)
        settled = max(settled, min(ready, len(tokens)))
        records.append({'endMs': chunk_end, 'settled': settled, 'isFinal': False})
        chunk_end += CHUNK_MS
    records[-1]['isFinal'] = True
    out_folder = os.path.join(RUNS, name + '.heads')
    os.makedirs(out_folder, exist_ok=True)
    index = []
    for head in HEADS:
        entry, values = first_heads[head]
        second_entry, second_values = second_heads[head]
        frame_ms = entry['frameMs']
        joined = array.array('f', values)
        joined += silence(entry, values, gap_ms // frame_ms)
        joined += frames(second_entry, second_values, from_ms // frame_ms, to_ms // frame_ms)
        total_frames = end_ms // frame_ms
        have = len(joined) // entry['classes']
        joined += silence(entry, values, max(0, total_frames - have))
        with open(os.path.join(out_folder, head + '.f32'), 'wb') as handle:
            joined.tofile(handle)
        index.append(dict(entry, frames=len(joined) // entry['classes']))
    json.dump(index, open(os.path.join(out_folder, 'index.json'), 'w', encoding='utf-8'), indent=2)
    joined_record = dict(first, file=name, tokens=tokens, chunkSettleRecords=records, durationMs=end_ms)
    json.dump(joined_record, open(os.path.join(RUNS, name + '.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'{name}: {first_run} + {second_run} {from_ms}-{to_ms} ms at {start_ms} ms · {len(moved)} tokens added · {end_ms} ms')


def cut(name, run, until_ms, tail_ms=2500):
    # A take that ends at until_ms, then silence: the learner stopped there
    record, heads = load(run)
    tokens = [token for token in record['tokens'] if token['lastMs'] <= until_ms]
    end_ms = ((until_ms + tail_ms) // CHUNK_MS + 1) * CHUNK_MS
    records = []
    settled = 0
    for chunk_end in range(CHUNK_MS, end_ms + 1, CHUNK_MS):
        ready = sum(1 for token in tokens if token['lastMs'] + SETTLE_MS <= chunk_end)
        settled = max(settled, ready)
        records.append({'endMs': chunk_end, 'settled': settled, 'isFinal': False})
    records[-1]['isFinal'] = True
    out_folder = os.path.join(RUNS, name + '.heads')
    os.makedirs(out_folder, exist_ok=True)
    index = []
    for head in HEADS:
        entry, values = heads[head]
        frame_ms = entry['frameMs']
        kept = frames(entry, values, 0, until_ms // frame_ms)
        kept += silence(entry, values, (end_ms - until_ms) // frame_ms)
        with open(os.path.join(out_folder, head + '.f32'), 'wb') as handle:
            kept.tofile(handle)
        index.append(dict(entry, frames=len(kept) // entry['classes']))
    json.dump(index, open(os.path.join(out_folder, 'index.json'), 'w', encoding='utf-8'), indent=2)
    json.dump(dict(record, file=name, tokens=tokens, chunkSettleRecords=records, durationMs=end_ms), open(os.path.join(RUNS, name + '.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'{name}: {run} up to {until_ms} ms, then silence · {len(tokens)} tokens · {end_ms} ms')


def start_at(name, run, from_ms, lead_ms=1000):
    # A take that begins at from_ms (after lead_ms of silence): the learner started reciting there
    record, heads = load(run)
    shift = lead_ms - from_ms
    tokens = []
    for token in record['tokens']:
        if token['firstMs'] >= from_ms:
            copy = dict(token)
            for key in ('firstMs', 'peakMs', 'lastMs'):
                if key in copy:
                    copy[key] = copy[key] + shift
            tokens.append(copy)
    first_entry = heads['log_probs'][0]
    end_ms = ((first_entry['frames'] * first_entry['frameMs'] + shift) // CHUNK_MS + 1) * CHUNK_MS
    records = []
    settled = 0
    for chunk_end in range(CHUNK_MS, end_ms + 1, CHUNK_MS):
        ready = sum(1 for token in tokens if token['lastMs'] + SETTLE_MS <= chunk_end)
        settled = max(settled, ready)
        records.append({'endMs': chunk_end, 'settled': settled, 'isFinal': False})
    records[-1]['isFinal'] = True
    out_folder = os.path.join(RUNS, name + '.heads')
    os.makedirs(out_folder, exist_ok=True)
    index = []
    for head in HEADS:
        entry, values = heads[head]
        frame_ms = entry['frameMs']
        kept = silence(entry, values, lead_ms // frame_ms)
        kept += frames(entry, values, from_ms // frame_ms, entry['frames'])
        total = end_ms // frame_ms
        have = len(kept) // entry['classes']
        kept += silence(entry, values, max(0, total - have))
        with open(os.path.join(out_folder, head + '.f32'), 'wb') as handle:
            kept.tofile(handle)
        index.append(dict(entry, frames=len(kept) // entry['classes']))
    json.dump(index, open(os.path.join(out_folder, 'index.json'), 'w', encoding='utf-8'), indent=2)
    json.dump(dict(record, file=name, tokens=tokens, chunkSettleRecords=records, durationMs=end_ms), open(os.path.join(RUNS, name + '.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'{name}: {run} from {from_ms} ms · {len(tokens)} tokens · {end_ms} ms')


if __name__ == '__main__':
    if sys.argv[1] == 'start':
        start_at(sys.argv[2], sys.argv[3], int(sys.argv[4]))
    elif sys.argv[1] == 'cut':
        cut(sys.argv[2], sys.argv[3], int(sys.argv[4]))
    else:
        main(sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]))
