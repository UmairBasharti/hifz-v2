// About, licences and privacy (UI_UX_SPEC §11): credits without implying endorsement (#40: the Indo-Pak layouts and
// font, the fallback font, the qaris, the word recordings, the translations), the data sources, what stays on the
// phone, and Quran Lab's licence in full (NPL-1.3, AGENTS.md rule 3)
import Constants from 'expo-constants';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { QURAN_LAB_LICENSE } from '../legal/quranlab-license';
import { makeStyles } from '../theme';

// The screen
export default function About() {
  const styles = useStyles();
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{t('about.title', { version: Constants.expoConfig?.version ?? '' })}</Text>
      <Text style={styles.body}>{t('about.intro')}</Text>
      <Section title={t('about.honestyTitle')}>{t('about.honesty')}</Section>
      <Section title={t('about.builtWithTitle')}>{t('about.builtWith')}</Section>
      <Section title={t('about.textTitle')}>{t('about.text')}</Section>
      <Section title={t('about.creditsTitle')}>{t('about.credits')}</Section>
      <Section title={t('about.privacyTitle')}>{t('about.privacy')}</Section>
      <Text style={styles.sectionTitle}>{t('about.licenceTitle')}</Text>
      <Text style={styles.licence}>{QURAN_LAB_LICENSE}</Text>
    </ScrollView>
  );
}

// A titled paragraph
function Section({ title, children }: { title: string; children: string }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.body}>{children}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  page: { padding: 20, paddingBottom: 48, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: colors.ink },
  section: { gap: 4 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 8 },
  body: { fontSize: 15, lineHeight: 22, color: colors.ink },
  licence: { fontSize: 12, lineHeight: 18, color: colors.textSecondary, fontFamily: 'monospace' },
}));
