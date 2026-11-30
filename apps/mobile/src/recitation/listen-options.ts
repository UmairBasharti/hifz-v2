// The choices Listen offers (listen.ts, Settings): the qaris, how many times the ayahs repeat, and the speeds. Kept
// apart from the player so the settings checks and the tests can read them
import type { PlainKey } from '../i18n';

// A qari: his quran.com recitation id, his name as people know it, the message key of his one-line description, and
// whether quran.com has him as one file per surah (with each ayah's place in it) instead of a file per ayah
export type Reciter = { id: number; name: string; detail: PlainKey; style: ReciterStyle; wholeSurah?: boolean };

// How a qari recites: steady (murattal), slow and melodic (mujawwad), or made for learning (teaching, children repeating)
export type ReciterStyle = 'murattal' | 'mujawwad' | 'learning';

// Every recitation quran.com offers with each ayah's file and word times (all twelve, owner 2026-11-29: "all the
// currently listed qari recitation in all modes"), by quran.com recitation id. Abdul Basit (murattal) first, the default
export const RECITERS: Reciter[] = [
  { id: 2, name: 'Abdul Basit', detail: 'reciter.abdulBasit', style: 'murattal' },
  { id: 1, name: 'Abdul Basit (Mujawwad)', detail: 'reciter.abdulBasitMujawwad', style: 'mujawwad' },
  { id: 7, name: 'Mishary al-Afasy', detail: 'reciter.afasy', style: 'murattal' },
  { id: 6, name: 'Mahmoud Khalil al-Husary', detail: 'reciter.husary', style: 'murattal' },
  { id: 12, name: 'al-Husary (teaching)', detail: 'reciter.husaryMuallim', style: 'learning' },
  { id: 9, name: 'al-Minshawi', detail: 'reciter.minshawi', style: 'murattal' },
  { id: 8, name: 'al-Minshawi (Mujawwad)', detail: 'reciter.minshawiMujawwad', style: 'mujawwad' },
  { id: 3, name: 'Abdur-Rahman as-Sudais', detail: 'reciter.sudais', style: 'murattal' },
  { id: 10, name: "Sa'ud ash-Shuraim", detail: 'reciter.shuraim', style: 'murattal' },
  { id: 4, name: 'Abu Bakr ash-Shatri', detail: 'reciter.shatri', style: 'murattal' },
  { id: 5, name: 'Hani ar-Rifai', detail: 'reciter.rifai', style: 'murattal' },
  { id: 11, name: 'Mohamed at-Tablawi', detail: 'reciter.tablawi', style: 'murattal' },
  // quran.com's newer list (api.qurancdn.com qdc), one file per surah: the teacher with children repeating after him
  // (owner, 2026-11-29: "where one reciter recites and after him a student"), and three more
  { id: 168, name: 'al-Minshawi with children', detail: 'reciter.minshawiKids', style: 'learning', wholeSurah: true },
  { id: 97, name: 'Yasser ad-Dussary', detail: 'reciter.dussary', style: 'murattal', wholeSurah: true },
  { id: 161, name: 'Khalifah at-Tunaiji', detail: 'reciter.tunaiji', style: 'murattal', wholeSurah: true },
  { id: 173, name: 'Mishary al-Afasy (2)', detail: 'reciter.afasy2', style: 'murattal', wholeSurah: true },
];

export const REPEATS = [1, 2, 3, 5, 10];

// A pause after each ayah (owner, 2026-11-29, after quran.com's repeat settings): none, a short one, or as long as the
// ayah took, so the learner can say it after the qari
export type ListenPause = 'off' | 'short' | 'repeat';
export const PAUSES: readonly ListenPause[] = ['off', 'short', 'repeat'];
export const SPEEDS = [0.75, 1, 1.25];
