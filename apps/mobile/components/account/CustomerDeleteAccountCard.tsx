import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { AUTH_PATHS, readsHindi } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { hiText } from '../../lib/hi-text';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card, InlineError } from '../ui';

/** Direct deletion, for customer-only accounts. Every other role sends a request (AccountDeletionRequestCard). */
export function CustomerDeleteAccountCard() {
  const styles = useThemedStyles(makeStyles);
  const { logout } = useAuth();
  const { t, language } = useLanguage();
  const L = (en: string, hi: string) => (readsHindi(language) ? hiText(hi) : en);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAccount() {
    setDeleting(true);
    setError(null);
    try {
      const result = await apiFetch<{ appleRevocation?: 'not_applicable' | 'completed' | 'manual_required' }>(`auth/${AUTH_PATHS.accountDeletion}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirmation: 'DELETE' }),
      });
      // The server has already revoked every session and stripped credentials. logout() still
      // clears this device's secure storage even when its best-effort server call is rejected.
      await logout();
      if (result.appleRevocation === 'manual_required') {
        Alert.alert(t.appleRevocationReminderTitle, t.appleRevocationReminderMessage);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : L('Could not delete your account. Please try again.', 'खाता नहीं हट सका। फिर कोशिश करें।'));
      setDeleting(false);
    }
  }

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>{L('Delete account', 'खाता हटाएँ')}</Text>
      {!confirming ? (
        <>
          <Text style={styles.note}>
            {L(
              "Permanently remove this account's sign-in details and revoke active sessions. Some de-identified booking, credit, subscription, ledger and security records may be retained where required.",
              'इस खाते के लॉगिन की जानकारी हमेशा के लिए हट जाएगी और सभी डिवाइस साइन आउट हो जाएँगे। ज़रूरत होने पर बुकिंग, क्रेडिट, सब्सक्रिप्शन, हिसाब और सुरक्षा के कुछ रिकॉर्ड बिना आपकी पहचान के रखे जा सकते हैं।',
            )}
          </Text>
          <Button title={L('Delete my account', 'मेरा खाता हटाएँ')} variant="outline" onPress={() => setConfirming(true)} style={styles.button} />
        </>
      ) : (
        <>
          <Text style={styles.warning}>
            {L(
              'This cannot be undone. Your email or phone sign-in and linked Google sign-in will be removed, and active sessions will be revoked.',
              'इसे वापस नहीं लाया जा सकता। आपका ईमेल या फ़ोन लॉगिन और जुड़ा हुआ Google लॉगिन हट जाएगा, और सभी डिवाइस साइन आउट हो जाएँगे।',
            )}
          </Text>
          {error && <InlineError message={error} />}
          <Button
            title={deleting ? L('Deleting account…', 'खाता हट रहा है…') : L('Permanently delete my account', 'मेरा खाता हमेशा के लिए हटाएँ')}
            onPress={() => void deleteAccount()}
            disabled={deleting}
            style={styles.button}
          />
          <Pressable accessibilityRole="button" disabled={deleting} onPress={() => { setConfirming(false); setError(null); }}>
            <Text style={styles.cancel}>{L('Keep my account', 'मेरा खाता रहने दें')}</Text>
          </Pressable>
        </>
      )}
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginTop: space[2], marginBottom: space[4] },
  title: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, color: color.ink, marginBottom: space[3] },
  note: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.muted },
  button: { marginTop: space[3] },
  warning: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: color.accent, lineHeight: lineHeightFor(fontSize.sm) },
  cancel: { marginTop: space[3], textAlign: 'center', fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
});
