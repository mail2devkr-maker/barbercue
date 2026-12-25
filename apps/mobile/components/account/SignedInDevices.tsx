import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AUTH_PATHS, readsHindi, type AuthSession } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { dateLocaleFor } from '../../lib/date-locale';
import { hiText } from '../../lib/hi-text';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { Card, InlineError } from '../ui';

/** Loads the signed-in devices each time the screen opens. `enabled: false` asks the server for nothing. */
export function useSignedInDevices(enabled = true) {
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const load = useCallback((isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setError(null);
    return apiFetch<AuthSession[]>(`auth/${AUTH_PATHS.sessions}`)
      .then(setSessions)
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : hi ? hiText('डिवाइस की सूची नहीं खुल सकी।') : 'Could not load your devices.'))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, [hi]);

  useFocusEffect(
    useCallback(() => {
      if (enabled) void load();
    }, [enabled, load]),
  );

  async function revoke(id: string) {
    setRevokingId(id);
    try {
      await apiFetch(`auth/${AUTH_PATHS.sessions}/${id}`, { method: 'DELETE' });
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : hi ? hiText('वह डिवाइस साइन आउट नहीं हो सका।') : 'Could not sign out that device.');
    } finally {
      setRevokingId(null);
    }
  }

  return { sessions, loading, refreshing, error, revokingId, revoke, refresh: () => void load(true) };
}

export function SignedInDevicesCard({ devices }: { devices: ReturnType<typeof useSignedInDevices> }) {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const { sessions, loading, error, revokingId, revoke } = devices;
  return (
    <Card style={styles.card}>
      <Text style={styles.cardTitle}>{t.signedInDevices}</Text>
      {loading && <ActivityIndicator color={color.muted} style={styles.spinner} />}
      {!loading &&
        sessions.map((session) => (
          <View key={session.id} style={styles.sessionRow}>
            <View style={styles.sessionInfo}>
              <Text style={styles.sessionDevice}>
                {session.deviceInfo ?? t.unknownDevice} {session.current ? `(${t.thisDevice})` : ''}
              </Text>
              <Text style={styles.sessionMeta}>{t.signedInOnPrefix}{new Date(session.createdAt).toLocaleDateString(dateLocaleFor(language))}</Text>
            </View>
            {!session.current && (
              <Pressable accessibilityRole="button" onPress={() => void revoke(session.id)} disabled={revokingId === session.id}>
                <Text style={styles.revokeText}>{revokingId === session.id ? t.signingOut : t.signOut}</Text>
              </Pressable>
            )}
          </View>
        ))}
      {error && <InlineError message={error} />}
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4] },
  cardTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, color: color.ink, marginBottom: space[3] },
  spinner: { marginVertical: space[2] },
  sessionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space[3], borderBottomWidth: 1, borderBottomColor: color.border },
  sessionInfo: { flex: 1, marginRight: space[3] },
  sessionDevice: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  sessionMeta: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: 2 },
  revokeText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: color.accent },
});
