// The bar under the Mushaf (UI_UX_SPEC §5.1): what is happening in a few words, then three labelled buttons where the
// thumb rests. Hide words / Show words on the left, the round Recite button in the middle, and on the right Hint while
// the words are hidden, or Listen (a qari recites) while they are shown. Actions, not modes: hiding the words is
// memorizing, showing them is reading along. The buttons are the Dock's, the same on every Quran screen
import { StyleSheet, View } from 'react-native';
import type { RecitationPhase } from '../recitation/controller';
import type { LevelStore } from '../recitation/level';
import { t } from '../i18n';
import { makeStyles } from '../theme';
import { Dock, DockButton, DockStatus } from './Dock';
import { MicButton } from './MicButton';

type Props = {
  phase: RecitationPhase;
  levels: LevelStore;
  wordsHidden: boolean;
  onToggleWords: () => void;
  onRecite: () => void;
  onHint: () => void;
  // Opens Listen; null while reciting (the microphone and the qari never run together)
  onListen: (() => void) | null;
  // The phone is on its side: one slim row, without the status line
  slim?: boolean;
};

// The status line and the three buttons
export function RecitationBar({ phase, levels, wordsHidden, onToggleWords, onRecite, onHint, onListen, slim = false }: Props) {
  const styles = useStyles();
  return (
    <View style={[styles.bar, slim && styles.barSlim]}>
      {!slim && <DockStatus text={statusLine(phase, wordsHidden)} />}
      <Dock
        slim={slim}
        left={<DockButton icon={wordsHidden ? 'eye-outline' : 'eye-off-outline'} label={t(wordsHidden ? 'bar.showWords' : 'bar.hideWords')} onPress={onToggleWords} />}
        middle={<MicButton listening={phase === 'reciting'} busy={phase === 'starting' || phase === 'stopping'} levels={levels} onPress={onRecite} slim={slim} />}
        right={wordsHidden ? <DockButton icon="bulb-outline" label={t('bar.hint')} onPress={onHint} /> : onListen !== null ? <DockButton icon="play-outline" label={t('bar.listen')} onPress={onListen} /> : undefined}
      />
    </View>
  );
}

// What the learner sees above the buttons
function statusLine(phase: RecitationPhase, wordsHidden: boolean): string {
  if (phase === 'starting') return t('bar.starting');
  if (phase === 'reciting') return t('bar.listening');
  if (phase === 'stopping') return t('bar.finishing');
  return t(wordsHidden ? 'bar.reciteFromMemory' : 'bar.readAlong');
}

const useStyles = makeStyles(() => StyleSheet.create({
  bar: { alignItems: 'center', paddingTop: 8 },
  barSlim: { paddingTop: 4 },
}));
