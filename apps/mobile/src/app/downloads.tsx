// Downloads on this phone (owner, 2026-11-29): everything the app has saved, each with its size and a Delete, so the
// learner keeps only what they use and the app stays light
import { ScrollView, StyleSheet } from 'react-native';
import { DownloadsList } from '../components/DownloadsList';
import { makeStyles } from '../theme';

// The screen
export default function Downloads() {
  const styles = useStyles();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <DownloadsList />
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, paddingBottom: 40 },
}));
