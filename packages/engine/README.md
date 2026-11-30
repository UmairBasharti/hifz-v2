# @hifzai/engine

HifzAI's recitation engine: it decides where the learner is and what to mark. Pure TypeScript, with no React and
no platform APIs, so the same code runs in the app, a web Worker, Node tests and the harness. The spec is
[docs/ALIGNMENT_ENGINE.md](../../docs/ALIGNMENT_ENGINE.md); §12 lists what this version (0.2.0, Stage 1) does and measured.

| Module | Job |
|---|---|
| `tracker.ts`, `alignment.ts` | Where the learner is: reveal, skip, ayah jump, restart, correction, stutter, added and wrong words (confirmed by the heads), stuck hints; the hifz gate's waiting at the expected word |
| `scorer.ts`, `ctc.ts`, `edits.ts` | Per-word evidence: full-sequence CTC LLRs of every single-unit edit inside word windows, fused and thresholded as the calibration says; one exact routine for replacing any stretch (edits, stopping forms, look-alikes) |
| `lookalikes.ts` | Look-alike words: Quran-wide consonant swaps (from the lookup) and nearby words two units away |
| `pace.ts`, `timing.ts` | The ḥaraka length, from forced alignment on the timing head |
| `policy.ts` | The four marks (O1, O2): red only past Quran Lab's strictest threshold or for a look-alike word; amber; grey |
| `gate.ts` | The hifz gate's ladder: tries per level, luqma, Strict ending, "I said it right" |
| `variants.ts`, `written.ts`, `prefixes.ts` | Waqf, ibtidāʾ and waṣl forms, from the written word when its text is known; the isti'ādha and Bismillah prefixes |
| `session.ts` | `RecitationSession`: chunks in, `WordEvent`s out; scores each take on its heads |
| `calibration.ts`, `vocabulary.ts` | Typed views of the model's calibration.json and token list (nothing hard-coded) |

```powershell
pnpm --filter @hifzai/engine test        # 99 unit tests, no audio, no key (one checks stopping forms against the whole Quran when quran-data is built)
pnpm --filter @hifzai/engine typecheck
pnpm harness evaluate <run> --range 105-114   # a recorded take through the whole engine (--gate normal: in the hifz gate)
pnpm harness regress                          # every take of tools/harness/corpus.json against its baseline
```
