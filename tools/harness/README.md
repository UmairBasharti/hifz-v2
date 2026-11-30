# Harness

Runs Quran Lab's TajweedFormer web/Node SDK (`@quran-lab/tajweedformer`, pinned 4.0.3) on the PC.
It reads what the model ships with and what it hears in recordings. In Phase 1 it becomes the audio
regression tool for the engine (ALIGNMENT_ENGINE §9.2).

Setup and the Phase 0 checks it answers: [docs/PHASE0.md](../../docs/PHASE0.md).

```powershell
copy .env.example .env      # then fill in the desktop key and app id
pnpm model-info              # model facts + calibration (out/model-info.json, out/calibration.json)
pnpm sample-clips            # the model's own clips, no mic or WAV needed (out/sample-clips.json)
pnpm reference-check         # model word boundaries vs our 6,236 ayahs (out/reference/)
pnpm transcribe a.wav b.wav  # what the model heard + sound settle latency (out/runs/)
pnpm transcribe a.wav --save-heads   # also keeps every head, for evaluate
pnpm evaluate a --range 105-114      # the saved take through the engine; red per 100 words (out/evaluate/)
pnpm evaluate a --range 18:1-20 --swap 18:2:10   # a seeded swap: the word is expected as its look-alike
pnpm evaluate a --range 112 --gate normal        # also replayed in the hifz gate (easy, normal, strict)
pnpm regress                         # every take of corpus.json against its baseline (reds, marks, swaps, speed)
pnpm test                    # unit tests, no key needed
pnpm typecheck
```

Node ≥ 22.18 runs the `.ts` files directly, with no build step. Use erasable TypeScript only
(no `enum`, no `namespace`). Output goes to `out/` (git-ignored). WAV input can be 8/16/24/32-bit PCM
or 32-bit float, any sample rate from 8 to 48 kHz, mono or stereo.
