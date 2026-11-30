// What the app's search looks in: the built-in index of surahs and juz, and the ayah rows of search-index.json, read
// the first time an ayah search needs them (about 3 MB, so not at start)
import { firstPageOfSurah, juzPagesFor, pageCountFor, pageOfAyahFor } from './edition';
import { allJuzs, allSurahs } from './quran';
import type { JuzInfo, SurahInfo } from './quran';
import type { MushafStyle } from '../recitation/settings';
import type { IndexRow, SearchData } from './search';

let rows: IndexRow[] | null = null;

// The app's search data for the Mushaf in use, with its own page numbers (#31: Indo-Pak results open Indo-Pak pages)
export function appSearchData(mushafStyle: MushafStyle): SearchData {
  const pages = {
    surahStart: (surah: SurahInfo) => firstPageOfSurah(mushafStyle, surah),
    juzPages: (juz: JuzInfo) => juzPagesFor(mushafStyle, juz.juz),
    ayahPage: (surah: number, ayah: number, madaniPage: number) => pageOfAyahFor(mushafStyle, surah, ayah, madaniPage),
  };
  return { surahs: allSurahs(), juzs: allJuzs(), rows: searchRows, pageCount: pageCountFor(mushafStyle), pages };
}

// The ayah rows, read once
function searchRows(): IndexRow[] {
  if (rows === null) rows = (require('../../assets/generated/search-index.json') as { ayahs: IndexRow[] }).ayahs;
  return rows;
}
