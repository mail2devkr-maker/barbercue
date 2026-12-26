import { useState, useSyncExternalStore } from 'react';
import { readsHindi, type Language } from '@barbercue/shared';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { PremiumButton, PremiumCard } from '../ui';
import { ApiError } from '../../lib/api';
import { acceptFieldNotice, clock, getFieldState, subscribeFieldState, type FieldState } from '../../lib/field/field-tracking';
import { fieldText as ft } from '../../lib/field/field-hindi';
import { hiDateLocale } from '../../lib/hi-text';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';

const day = (iso: string, language: Language) => new Date(iso).toLocaleDateString(readsHindi(language) ? hiDateLocale() : 'en-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' });

function describe(s: FieldState, language: Language): { tone: 'on' | 'off' | 'warn'; title: string; text: string; settings?: boolean } {
  if (s.phase === 'on') return { tone: 'on', title: ft('Location is on'), text: s.endsAt ? ft('Recording for work until {0}. It stops when you sign out.', clock(s.endsAt)) : ft('Recording for work until your day ends. It stops when you sign out.') };
  if (s.phase === 'blocked') {
    if (!s.gpsEnabled) return { tone: 'warn', title: ft('Phone location is switched off'), text: ft('Switch on location in your phone settings. Your manager can see that tracking is off.'), settings: true };
    if (s.permission === 'APPROXIMATE') return { tone: 'warn', title: ft('Location is not precise'), text: ft('Allow precise location for FastQue in your phone settings, so visits can be matched to the right salon.'), settings: true };
    return { tone: 'warn', title: ft('Location permission is off'), text: ft('Allow location for FastQue in your phone settings. Your manager can see that tracking is off.'), settings: true };
  }
  if (s.phase === 'unsupported') return { tone: 'warn', title: ft('This app version cannot record field work'), text: ft('Install the FastQue app version your manager sent you.') };
  return { tone: 'off', title: ft('Location is off'), text: s.me?.nextStartAt ? ft('Outside working hours. Open the app on {0} at {1}.', day(s.me.nextStartAt, language), clock(s.me.nextStartAt)) : ft('Outside working hours.') };
}

/** What the employee sees about tracking, plus the one action: capture a salon visit. */
export function FieldStatusCard({ userId, onCapture }: { userId: string; onCapture: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const s = useSyncExternalStore(subscribeFieldState, getFieldState, getFieldState);
  const { language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (s.phase === 'hidden') return null;
  const raw = error ?? s.error;
  const problem = raw && ft(raw);
  if (s.phase === 'loading') return problem ? <Text accessibilityRole="alert" style={styles.error}>{problem}</Text> : null;

  if (s.phase === 'notice' && s.me) {
    const agree = async () => {
      setBusy(true);
      setError(null);
      try {
        await acceptFieldNotice(userId);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'This could not be saved. Please try again.');
      } finally {
        setBusy(false);
      }
    };
    const { hours, notice } = s.me;
    return (
      <PremiumCard strong style={styles.card}>
        <Text style={styles.title}>{ft('Location during working hours')}</Text>
        {notice.points.map((p) => <Text key={p} style={styles.point}>{`•  ${ft(p)}`}</Text>)}
        <Text style={styles.text}>{ft('Your working hours: {0} to {1}, {2}. Location history is deleted after {3} days.', hours.start, hours.end, hours.days.map((d) => ft(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d])).join(', '), notice.locationRetentionDays)}</Text>
        {problem ? <Text accessibilityRole="alert" style={styles.error}>{problem}</Text> : null}
        <PremiumButton title={ft('I understand and agree')} onPress={() => void agree()} loading={busy} style={styles.button} />
      </PremiumCard>
    );
  }

  const d = describe(s, language);
  const kept = [s.waitingVisits ? ft(s.waitingVisits === 1 ? '{0} visit' : '{0} visits', s.waitingVisits) : null, s.waiting ? ft('locations') : null].filter((x): x is string => x !== null);
  const waiting = kept.length === 2 ? ft('{0} and {1}', ...kept) : kept[0];
  return (
    <PremiumCard strong style={styles.card}>
      <View style={styles.row} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${d.title}. ${d.text}`}>
        <View style={[styles.dot, d.tone === 'on' ? styles.dotOn : d.tone === 'warn' ? styles.dotWarn : null]} />
        <View style={styles.flex}>
          <Text style={styles.title}>{d.title}</Text>
          <Text style={styles.text}>{d.text}</Text>
        </View>
      </View>
      {waiting ? <Text style={styles.text}>{ft('Saved on this phone: {0}. Sent when there is internet.', waiting)}</Text> : null}
      {problem ? <Text accessibilityRole="alert" style={styles.error}>{problem}</Text> : null}
      {d.settings ? <PremiumButton title={ft('Open phone settings')} variant="secondary" onPress={() => void Linking.openSettings()} style={styles.button} /> : null}
      <PremiumButton title={ft('Capture Salon Visit')} onPress={onCapture} style={styles.button} />
    </PremiumCard>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) =>
  StyleSheet.create({
    card: { marginBottom: space[3] },
    row: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
    flex: { flex: 1 },
    dot: { width: 12, height: 12, borderRadius: 6, marginTop: 6, backgroundColor: fastQue.textMuted },
    dotOn: { backgroundColor: fastQue.success },
    dotWarn: { backgroundColor: fastQue.warning },
    title: { color: fastQue.text, fontFamily: font.bodyBold, fontSize: fontSize.base, marginBottom: space[1] },
    text: { color: fastQue.textSecondary, fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: 22 },
    point: { color: fastQue.text, fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: 22, marginBottom: space[2] },
    error: { color: fastQue.error, fontFamily: font.bodyMedium, fontSize: fontSize.sm, marginTop: space[2] },
    button: { marginTop: space[3] },
  });
