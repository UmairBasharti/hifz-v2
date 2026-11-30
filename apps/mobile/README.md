# @hifzai/mobile

The HifzAI app (Expo SDK 58, a development build, not Expo Go). Phase 2 starts with Juz ʿAmma (surahs 78–114):
Memorize mode on the Madani Mushaf (QCF v2, the 1421 AH print), live word reveal, red marks, the hint ladder, the mic level and "▶ Me".
Specs: [docs/UI_UX_SPEC.md](../../docs/UI_UX_SPEC.md), capture design [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) §4.3.

## Once

```powershell
copy quranlab.properties.example quranlab.properties   # then paste your Android apps key (git-ignored)
# then the data build, in the order the root README gives (fetch-quran-text … build-app-data → assets/generated/)
```

## Build and run on the phone (USB debugging on)

```powershell
npx expo prebuild --platform android --no-clean   # generates or updates android/ (never edit it by hand)
npx expo run:android                     # builds, installs, starts Metro; the app loads JS over USB
```

Supports **Android 8.0 and newer** (Quran Lab's SDK needs minSdk 26), on arm64-v8a and armeabi-v7a phones.
Tester builds (`./gradlew :app:assembleRelease`) carry the JavaScript inside and run without the laptop; they stay
debuggable because the Quran Lab key is a development key (`plugins/with-debuggable-release.js`).

Debug builds are signed with `~/.android/debug.keystore` (the `with-shared-debug-keystore` plugin), the same as the
Phase 0 trial app, so the app installs over it as `com.hifzai.app`.

Native code lives in [modules/tajweed-sdk](../../modules/tajweed-sdk): the Quran Lab SDK, our own microphone, takes,
heads per chunk, mic level and replay. The recitation logic is [packages/engine](../../packages/engine).
