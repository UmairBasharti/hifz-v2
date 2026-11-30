// Privacy (MASTER_PLAN 4.11, #56): in plain points what stays on the phone and what leaves it, including what Quran
// Lab's speech SDK always sends (it has no switch for it) and what quran.com sees when something is downloaded. The
// hosted privacy policy for the Play Store (Stage 8) says the same
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { makeStyles, useColors } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

// The points, each with its picture
const POINTS: { icon: IconName; title: PlainKey; body: PlainKey }[] = [
  { icon: 'mic-off-outline', title: 'privacy.audioTitle', body: 'privacy.audio' },
  { icon: 'phone-portrait-outline', title: 'privacy.phoneTitle', body: 'privacy.phone' },
  { icon: 'person-remove-outline', title: 'privacy.noAccountTitle', body: 'privacy.noAccount' },
  { icon: 'pulse-outline', title: 'privacy.sdkTitle', body: 'privacy.sdk' },
  { icon: 'cloud-download-outline', title: 'privacy.downloadsTitle', body: 'privacy.downloads' },
  { icon: 'ban-outline', title: 'privacy.noAdsTitle', body: 'privacy.noAds' },
  { icon: 'trash-outline', title: 'privacy.deleteTitle', body: 'privacy.delete' },
];

// The screen
export default function Privacy() {
  const styles = useStyles();
  const colors = useColors();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {POINTS.map((point) => (
        <View key={point.title} style={styles.point}>
          <View style={styles.icon}>
            <Ionicons name={point.icon} size={22} color={colors.accent} />
          </View>
          <View style={styles.text}>
            <Text style={styles.title}>{t(point.title)}</Text>
            <Text style={styles.body}>{t(point.body)}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  point: { flexDirection: 'row', gap: 14 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  text: { flex: 1, gap: 4 },
  title: { fontSize: 16, fontWeight: '700', color: colors.ink },
  body: { fontSize: 15, lineHeight: 22, color: colors.textSecondary },
}));
