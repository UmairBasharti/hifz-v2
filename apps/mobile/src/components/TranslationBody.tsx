// A translation's words with its emblems drawn as quran.com draws them (translationRuns): in Urdu each ﷺ and ﷻ in the
// Indo-Pak Nastaleeq font, a little smaller, in its place in the line. It goes inside the translation's own Text
import { Text } from 'react-native';
import { INDOPAK_FAMILY } from '../data/indopak';
import { translationRuns } from '../data/translation-text';

// How big an emblem is beside the words around it
const EMBLEM_SCALE = 0.85;

// The runs of the text, the emblems in their own font
export function TranslationBody({ text, language, fontSize }: { text: string; language: string; fontSize: number }) {
  return (
    <>
      {translationRuns(text, language).map((run, index) =>
        run.emblem ? <Text key={index} style={{ fontFamily: INDOPAK_FAMILY, fontSize: fontSize * EMBLEM_SCALE }}>{run.text}</Text> : run.text,
      )}
    </>
  );
}
