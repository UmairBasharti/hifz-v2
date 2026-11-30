# @hifzai/quran-data

Builds HifzAI's offline Quran data (Ḥafṣ ʿan ʿĀṣim, Madani Uthmani) and links every word to the model's reference
units. Spec: [docs/MUSHAF_DATA.md](../../docs/MUSHAF_DATA.md) (§8 for this build). The full order, from a fresh clone
to the app's data, is in the [README](../../README.md#3-build-the-quran-data).

```powershell
pnpm --filter @hifzai/quran-data fetch-quran-text   # once: the Uthmani word text (quran.com API v4) → cache/quran-text/
pnpm harness model-info          # once: vocabulary, build, calibration
pnpm harness reference-check     # once per model: units.jsonl
pnpm --filter @hifzai/quran-data build-data   # → generated/ (git-ignored)
pnpm --filter @hifzai/quran-data build-lookalikes   # → generated/lookalikes-<model>.json: Quran word stems that differ by two consonants swapped
pnpm --filter @hifzai/quran-data test
```

`build-data` reads the text `fetch-quran-text` downloaded (the requests HifzAI v1 made, in the shape v1 cached as
`quran_data.json`; `--v1 <path>` or `HIFZ_V1_QURAN_DATA` reads another file of that shape) and the harness output
(`--harness-out <path>`). It fails if any of the 6,236 ayahs cannot be linked, or if any source lacks a licence entry
in `sources.json`.
