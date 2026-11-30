# HifzAI

A free Quran memorisation (hifz) app for Android. You recite from memory and each word appears as you say it.
Possible slips are marked, and a gentle help ladder gives you the next word only when you are stuck. Speech
recognition runs **on your phone**, so your voice never leaves it.

Free forever: no ads, no payments, no paid tier, no account needed.

<p>
  <img src="docs/media/home.png" width="200" alt="Home: today's plan and the surah list">
  <img src="docs/media/reading.png" width="200" alt="The Madani Mushaf page">
  <img src="docs/media/hide-words.png" width="200" alt="Reciting with the words hidden">
  <img src="docs/media/listen.png" width="200" alt="Listen: the qari's word lit as he recites">
</p>

> **Honesty first.** Automatic feedback can be wrong. HifzAI is a practice aid: it says "possible slip", never "wrong",
> and it does not replace a qualified teacher. It is never a ruling on anyone's recitation.

## What it does

- **Recite from memory.** Each word appears as you say it, on the Madani Mushaf (the King Fahd Complex 1421 AH
  print) or the Indo-Pak Mushaf (15 lines, or 13 lines in the Qudratullah or Taj Company layouts).
- **A live check of every word, like a teacher.** Words hidden or shown, each word is judged the moment you say it:
  a different word or a clear zabar / zer / pesh slip turns red at once with a soft buzz, and saying it right clears
  it. Tap a marked word to hear it and see what was expected.
- **Hide words.** Recite with the page hidden. If you are stuck, the app helps step by step, and after three tries the
  qari says the word for you.
- **Today's plan.** A new lesson (sabaq), recent revision (sabqi) and old revision (manzil) every day, with a daily
  goal and an optional reminder.
- **Listen.** 16 qaris word by word, with repeat (all ayahs or each ayah), speed and pause; tap any word to hear it.
  Download a surah to listen offline.
- **Read.** Ayah by ayah with translations and transliteration, or page by page as printed. Search by text, or recite
  an ayah to find it.
- **Progress.** Minutes each day, the days in a row, and the words you found hard to practise again.

### What it checks, honestly

The speech model (Quran Lab's TajweedFormer V4) is validated for words, letters, zabar / zer / pesh, and long or short
vowels, so those are what HifzAI judges. Red needs the model to be very sure: a correct word should never be marked,
and a missed slip is better than a false one. Ghunnah, qalqalah, shadda, idghām, ikhfāʾ and tafkhīm are not validated
by the model, so the app does not judge them. Feedback can be wrong and never replaces a teacher.

## Install it on your phone

You need an Android phone with **Android 8.0 or newer** and about **250 MB free** (the app, plus the speech model it
downloads once).

1. On your phone, open the [latest release](../../releases/latest) and download the `.apk` file under **Assets**.
2. Open the downloaded file. Android asks whether your browser (or Files app) may install apps: tap **Settings**,
   turn on **Allow from this source**, go back and tap **Install**. HifzAI is not on Google Play yet, so this is
   expected. If Google Play Protect offers to scan the app, let it.
3. Open HifzAI. A short welcome explains what it does, then it downloads the **speech model** (about 53 MB, once).
   Wi-Fi is best, but any connection works.
4. Tap the microphone and allow it when Android asks. That's all.

**Updating:** download the newer `.apk` from Releases and install it over the old one. Your progress and settings stay.

### What works offline

| | |
|---|---|
| **Always offline, after the first launch** | Reciting and the word-by-word checking, the Indo-Pak Mushafs (all three), Juz ʿAmma in the Madani Mushaf, Search, Progress, Today's plan and reminders |
| **Offline once you download it** | The rest of the Madani Mushaf, one juz at a time (about 7 MB each), translations, and a qari's surah ("Download for offline") |
| **Needs the internet** | Listening to a qari you have not downloaded, and a word's recording |

The Madani Mushaf is kept out of the app until you need it because all 29 other juz together are about 200 MB, mostly
the King Fahd Complex's page fonts (one font for each of the 604 pages). Nothing downloads on its own: every download
starts when you tap it, apart from the speech model at the start.

### Privacy

- Your recitation audio never leaves your phone unless you save or share a recording yourself.
- "Keep my last take for replay" keeps it in memory only, until you leave the recitation (Settings can turn it off).
- Quran Lab's recitation sharing is **off**. Quran Lab's speech engine always sends anonymous daily usage totals and
  error reports (no audio, no Quran text) and, to protect its service, device integrity signals.
- No account, no ads, no tracking by HifzAI.

## Build it from source

The repository holds HifzAI's own code only. The Quran text, fonts, layouts and the speech model belong to the
organisations named under [Credits](#credits): the data build downloads them onto your machine (into git-ignored
folders), and nothing it downloads is ever committed.

### Tools

- **Node.js 22.18 or newer** (it runs the TypeScript build scripts directly) and **pnpm 12.21.0**
  (`corepack enable`, or `npx pnpm@12.21.0` wherever this page says `pnpm`)
- **Android Studio** (its JDK and the Android SDK) and **Git**
- An Android phone with USB debugging on, to install your build

The Android build is set up to work on a 4 GB laptop (one Gradle worker, a small heap); close Android Studio and the
browser while it builds.

### 1. Clone and install

```sh
git clone <this repository>
cd <its folder>
pnpm install
```

### 2. Your own Quran Lab keys

The speech recognition is Quran Lab's TajweedFormer, free for non-profit apps under the
[Quran-Lab No-Profit License 1.3](https://sdk.quranlab.ai). Register at [sdk.quranlab.ai](https://sdk.quranlab.ai)
and make two keys:

- **An Android key.** It is tied to the app's id, `com.hifzai.app`; to register your own id, change
  `expo.android.package` in [apps/mobile/app.json](apps/mobile/app.json) to match. Copy
  `apps/mobile/quranlab.properties.example` to `apps/mobile/quranlab.properties` and paste the key there.
- **A desktop key with an app id**, for the data build. Copy `tools/harness/.env.example` to `tools/harness/.env`
  and fill in both values.

Both files are git-ignored. Never commit a key.

### 3. Build the Quran data

Each step downloads its sources once into `packages/quran-data/cache/` and keeps them, so later runs work offline.

```sh
pnpm --filter @hifzai/quran-data fetch-quran-text    # the Uthmani word text (quran.com API)
pnpm harness model-info                              # the speech model's units and calibration
pnpm harness reference-check                         # every ayah's expected sounds, from the model
pnpm --filter @hifzai/quran-data build-data          # the text linked word by word to the model
pnpm --filter @hifzai/quran-data build-lookalikes    # words that differ by two letters swapped
pnpm --filter @hifzai/quran-data fetch-madani-v2     # Madani layout (quran.com API) and KFGQPC fonts (QUL)
pnpm --filter @hifzai/quran-data fetch-indopak       # Indo-Pak 15-line layout (quran.com API) and font (QUL)
pnpm --filter @hifzai/quran-data import-indopak13 --qudratullah <file.db> --taj <file.db> --script <file.db>
pnpm --filter @hifzai/quran-data build-app-data      # the app's data, fonts and the 29 Madani juz packs
```

`import-indopak13` reads three SQLite files you download yourself from the
[Quranic Universal Library](https://qul.tarteel.ai) (a free account): "Indopak 13 lines layout (Qudratullah)",
"Indopak 13 lines layout (Taj company)" and "Indopak Nastaleeq script - Word by Word". The build refuses any source
without a licence entry and records each one with its SHA-256 in `sources.json`.

Optional, for the engine only (the app does not use it yet): `build-lengthening` reads Quran Lab's
[quran-tajweed-phonetics](https://huggingface.co/datasets/Quran-Lab/quran-tajweed-phonetics) (NPL-1.2), downloaded by
hand into `packages/quran-data/cache/quran-tajweed-phonetics/`.

### 4. Build and install the app

```sh
cd apps/mobile
npx expo prebuild --platform android --no-clean
cd android
./gradlew assembleRelease          # gradlew.bat on Windows
adb install -r app/build/outputs/apk/release/app-release.apk
```

The app downloads the Madani juz packs from HifzAI's server and checks each file's SHA-256 against the ones your data
build put in the app. If your packs differ from ours, host your own: `build-app-data` writes them to
`packages/quran-data/packs/`, `pnpm --filter @hifzai/quran-data serve-packs` serves them to a phone on your network
for testing, and `expo.extra.packBaseUrl` in `app.json` says where the app fetches them.

### Tests

```sh
pnpm test        # every package: engine, data build, app logic, harness
pnpm typecheck
```

### How the code is laid out

| Folder | What it is |
|---|---|
| [apps/mobile](apps/mobile) | The Expo (React Native) app, TypeScript |
| [modules/tajweed-sdk](modules/tajweed-sdk) | Kotlin module around Quran Lab's Android SDK: the microphone, takes, replay, downloads |
| [packages/engine](packages/engine) | The alignment engine, pure TypeScript: follows the recitation word by word and decides what is a possible slip |
| [packages/quran-data](packages/quran-data) | The data build: text, layouts, fonts, juz packs, each source with its licence |
| [tools/harness](tools/harness) | Runs the speech model on recordings on a PC; regression tests for the engine |

Rules for contributors and coding agents: [AGENTS.md](AGENTS.md).

## Credits

HifzAI stands on the work of others, and none of them endorse it.

- **[Quran Lab](https://sdk.quranlab.ai)**: the TajweedFormer speech model and SDK, which hear the recitation on the
  phone (Quran-Lab No-Profit License 1.3, shown in full in the app under About); the tajweed phonetics dataset
  (NPL-1.2) for the engine.
- **[Quran.com / Quran Foundation](https://quran.com)**: the Uthmani word text and the Madani page layout, the
  Indo-Pak 15-line layout, the qari recitations and their word timings, the word recordings, translations and
  transliteration, hizb and sajdah places.
- **[King Fahd Glorious Quran Printing Complex](https://qurancomplex.gov.sa)** (KFGQPC), Madinah: the QCF v2 page
  fonts of the 1421 AH Mushaf and the Uthmanic Script HAFS font, used free of charge and unmodified under the Complex's
  terms.
- **[Quranic Universal Library (QUL)](https://qul.tarteel.ai) by Tarteel**: the Indo-Pak 13-line layouts
  (Qudratullah, Taj Company), the Indo-Pak word text, the "Indopak Nastaleeq" font (made for QuranWBW and quran.com),
  the surah frame, and the surah-name font by Naveed Ahmad and Muath Ahmed Ibn-Hassan (CC BY 4.0).
- **[QuranicAudio](https://quranicaudio.com)**: some of the whole-surah recitations.
- Translation fonts: Figtree, Be Vietnam Pro and Noto Nastaliq Urdu (SIL Open Font License 1.1).

**HifzAI's own work:** the alignment engine that follows each word and judges it, the hidden-words gate and help
ladder, Today's plan and revision, the app and its design, the data build, the look-alike word list, and Listen's
repeat and offline logic. By Umair Basharti.

This version replaces [the first HifzAI](https://github.com/UmairBasharti/hifzquran), which recognised the
recitation with Whisper on a server.

## Licence

HifzAI's own code is under the [MIT License](LICENSE). The speech model and SDK are Quran Lab's, under the
Quran-Lab No-Profit License 1.3 (never charged for, shown in full in the app); fonts, Quran text, translations and
recitations keep their own licences, listed under Credits and in `packages/quran-data/sources.json`.
