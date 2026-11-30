// Ayah by ayah | Reading: two tabs across the top, as quran.com's Verse by Verse | Reading (a small toggle in the header
// was easy to miss). The reader and the recitation screen show the same tabs and share the choice (owner, 2026-11-29:
// reciting or listening from the ayah view must stay in it)
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { updateSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';

// The two tabs; choosing one is kept in Settings
export function ViewTabs({ view }: { view: 'pages' | 'ayahs' }) {
  const styles = useStyles();
  return (
    <View style={styles.viewTabs}>
      <ViewTab icon="list" label={t('reader.tabAyahs')} chosen={view === 'ayahs'} onPress={() => updateSettings({ readerView: 'ayahs' })} />
      <ViewTab icon="book-outline" label={t('reader.tabPages')} chosen={view === 'pages'} onPress={() => updateSettings({ readerView: 'pages' })} />
    </View>
  );
}

// One of the two tabs: underlined in green when chosen
function ViewTab({ icon, label, chosen, onPress }: { icon: 'list' | 'book-outline'; label: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const color = chosen ? colors.accent : colors.textSecondary;
  return (
    <Pressable onPress={onPress} style={[styles.viewTab, { borderBottomColor: chosen ? colors.accent : 'transparent' }]} accessibilityRole="tab" accessibilityState={{ selected: chosen }}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.viewTabText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  viewTabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.surface },
  viewTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderBottomWidth: 3 },
  viewTabText: { fontSize: 15, fontWeight: '600' },
}));
