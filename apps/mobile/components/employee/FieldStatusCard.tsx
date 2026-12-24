import { useState, useSyncExternalStore } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { PremiumButton, PremiumCard } from '../ui';
import { ApiError } from '../../lib/api';
import { acceptFieldNotice, clock, getFieldState, subscribeFieldState, type FieldState } from '../../lib/field/field-tracking';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' });

function describe(s: FieldState): { tone: 'on' | 'off' | 'warn'; title: string; text: string; settings?: boolean } {
  if (s.phase === 'on') return { tone: 'on', title: 'Location is on', text: `Recording for work until ${s.endsAt ? clock(s.endsAt) : 'your day ends'}. It stops when you sign out.` };
  if (s.phase === 'blocked') {
    if (!s.gpsEnabled) return { tone: 'warn', title: 'Phone location is switched off', text: 'Switch on location in your phone settings. Your manager can see that tracking is off.', settings: true };
    if (s.permission === 'APPROXIMATE') return { tone: 'warn', title: 'Location is not precise', text: 'Allow precise location for FastQue in your phone settings, so visits can be matched to the right salon.', settings: true };
    return { tone: 'warn', title: 'Location permission is off', text: 'Allow location for FastQue in your phone settings. Your manager can see that tracking is off.', settings: true };
  }
  if (s.phase === 'unsupported') return { tone: 'warn', title: 'This app version cannot record field work', text: 'Install the FastQue app version your manager sent you.' };
  return { tone: 'off', title: 'Location is off', text: s.me?.nextStartAt ? `Outside working hours. Open the app on ${day(s.me.nextStartAt)} at ${clock(s.me.nextStartAt)}.` : 'Outside working hours.' };
}

/** What the employee sees about tracking, plus the one action: capture a salon visit. */
export function FieldStatusCard({ userId, onCapture }: { userId: string; onCapture: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const s = useSyncExternalStore(subscribeFieldState, getFieldState, getFieldState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (s.phase === 'hidden') return null;
  const problem = error ?? s.error;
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
        <Text style={styles.title}>Location during working hours</Text>
        {notice.points.map((p) => <Text key={p} style={styles.point}>{`•  ${p}`}</Text>)}
        <Text style={styles.text}>{`Your working hours: ${hours.start} to ${hours.end}, ${hours.days.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}. Location history is deleted after ${notice.locationRetentionDays} days.`}</Text>
        {problem ? <Text accessibilityRole="alert" style={styles.error}>{problem}</Text> : null}
        <PremiumButton title="I understand and agree" onPress={() => void agree()} loading={busy} style={styles.button} />
      </PremiumCard>
    );
  }

  const d = describe(s);
  const waiting = [s.waitingVisits ? `${s.waitingVisits} ${s.waitingVisits === 1 ? 'visit' : 'visits'}` : null, s.waiting ? 'locations' : null].filter(Boolean).join(' and ');
  return (
    <PremiumCard strong style={styles.card}>
      <View style={styles.row} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${d.title}. ${d.text}`}>
        <View style={[styles.dot, d.tone === 'on' ? styles.dotOn : d.tone === 'warn' ? styles.dotWarn : null]} />
        <View style={styles.flex}>
          <Text style={styles.title}>{d.title}</Text>
          <Text style={styles.text}>{d.text}</Text>
        </View>
      </View>
      {waiting ? <Text style={styles.text}>{`Saved on this phone: ${waiting}. Sent when there is internet.`}</Text> : null}
      {problem ? <Text accessibilityRole="alert" style={styles.error}>{problem}</Text> : null}
      {d.settings ? <PremiumButton title="Open phone settings" variant="secondary" onPress={() => void Linking.openSettings()} style={styles.button} /> : null}
      <PremiumButton title="Capture Salon Visit" onPress={onCapture} style={styles.button} />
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
