# Phase 0 Android trial app

A bare Kotlin app that measures Quran Lab's TajweedFormer SDK on a real phone: download, offline
start, latency, battery and heat, take restart gap. **Throwaway:** it never grows into the product
(that will be `apps/mobile`, an Expo app).

How to build, run it and read its logs: [docs/PHASE0.md](../../docs/PHASE0.md), steps 1, 3, 5 and 6.

- Key: `local.properties` → `QURANLAB_KEY=qlk_v1_…` (see `local.properties.example`). Git-ignored.
- Application id `com.hifzai.app` (the key is bound to it). Namespace `com.hifzai.trial`.
- AGP 9.5.1 with built-in Kotlin, Gradle 9.6.1, compileSdk/targetSdk 36, minSdk 26 (the SDK's minimum).
- SDK `ai.quranlab:tajweedformer:3.1.5`, pinned.

| File | What it does |
|---|---|
| `TrialRunner.kt` | Every measurement (one per button) |
| `MainActivity.kt` | The screen: buttons, status, live log |
| `PushCapture.kt` | Our own microphone (VOICE_RECOGNITION, 16 kHz float) for push takes |
| `Measurements.kt` | Word settle latency, real-time factor, percentiles |
| `DeviceStats.kt` | Battery, temperature, thermal status |
| `TrialLog.kt`, `WavWriter.kt` | JSONL log and WAV files in the app's external files folder |
