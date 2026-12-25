import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { readsHindi } from '@barbercue/shared';
import { useAuth } from '../../lib/auth-context';
import { hiText } from '../../lib/hi-text';
import { useLanguage } from '../../lib/language-context';
import { setMobileOwnerVoiceProfile, useMobileOwnerVoiceProfile } from '../../lib/owner-voice-preference';
import { registerPushDeviceForUser } from '../../lib/push-notifications';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card } from '../ui';

type PhoneAlerts = 'on' | 'silent' | 'off' | 'ask';

/** What the phone itself allows FastQue to do; null while unknown (and always on web). */
function usePhoneAlerts(): { state: PhoneAlerts | null; allow: () => Promise<void> } {
  const { user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;
  const [state, setState] = useState<PhoneAlerts | null>(null);
  const last = useRef<PhoneAlerts | null>(null);

  const refresh = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      const permission = await Notifications.getPermissionsAsync();
      const next: PhoneAlerts = !permission.granted
        ? permission.status === 'undetermined' && permission.canAskAgain ? 'ask' : 'off'
        : permission.ios?.allowsSound === false ? 'silent' : 'on';
      // Just switched on in the phone's settings: register now instead of at the next app start.
      const wasOff = last.current === 'off' || last.current === 'ask';
      if (wasOff && permission.granted) void registerPushDeviceForUser(userRef.current);
      last.current = next;
      setState(next);
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    // The owner comes back here from the phone's settings.
    const subscription = AppState.addEventListener('change', (next) => { if (next === 'active') void refresh(); });
    return () => subscription.remove();
  }, [refresh]);

  const allow = useCallback(async () => {
    await registerPushDeviceForUser(userRef.current);
    last.current = null;
    await refresh();
  }, [refresh]);

  return { state, allow };
}

/**
 * Spoken announcements on or off, and what the phone's own notifications are allowed to do.
 * `onChooseVoice` adds the way to the voice screen; on that screen itself it is left out.
 */
export function OwnerSoundAlertsCard({ onChooseVoice }: { onChooseVoice?: () => void }) {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const say = (en: string, hi: string) => (readsHindi(language) ? hiText(hi) : en);
  const phone = usePhoneAlerts();
  const profile = useMobileOwnerVoiceProfile();

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>{say('Sound & alerts', 'आवाज़ और अलर्ट')}</Text>
      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.switchTitle}>{say('Spoken announcements', 'बोलकर सूचना')}</Text>
          <Text style={styles.switchNote}>
            {say('Says new queue customers and bookings out loud while FastQue is open on this phone.', 'इस फ़ोन पर FastQue खुला हो तो कतार के नए ग्राहक और बुकिंग बोलकर बताता है।')}
          </Text>
        </View>
        <Switch
          accessibilityLabel={say('Spoken announcements', 'बोलकर सूचना')}
          value={profile.enabled}
          onValueChange={(enabled) => { void setMobileOwnerVoiceProfile({ ...profile, enabled }); }}
          trackColor={{ true: color.accent, false: color.muted }}
          thumbColor="#fff"
        />
      </View>
      {profile.enabled ? <Text style={styles.switchNote}>{say('Hear nothing? Turn up the volume and turn off silent mode.', 'कुछ सुनाई नहीं दिया? वॉल्यूम बढ़ाएँ और साइलेंट मोड बंद करें।')}</Text> : null}
      {profile.enabled && onChooseVoice ? (
        <Button title={say('Choose and hear the voice', 'आवाज़ चुनें और सुनें')} variant="outline" onPress={onChooseVoice} style={styles.phoneButton} />
      ) : null}

      {phone.state ? (
        <View style={styles.phone}>
          <Text style={styles.switchTitle}>{say('Phone notifications', 'फ़ोन की सूचनाएँ')}</Text>
          <Text style={phone.state === 'on' ? styles.switchNote : styles.warning}>
            {phone.state === 'on'
              ? say('On. FastQue can alert you when the app is closed.', 'चालू हैं। ऐप बंद होने पर भी FastQue आपको बता सकता है।')
              : phone.state === 'silent'
                ? say('On, but without sound. Turn on Sounds for FastQue in the phone settings.', 'चालू हैं, पर बिना आवाज़ के। फ़ोन की सेटिंग में FastQue के लिए Sounds चालू करें।')
                : say('Off. You will not be alerted when the app is closed.', 'बंद हैं। ऐप बंद होने पर आपको सूचना नहीं मिलेगी।')}
          </Text>
          {phone.state === 'ask' ? (
            <Button title={say('Allow notifications', 'सूचनाएँ चालू करें')} variant="outline" onPress={() => void phone.allow()} style={styles.phoneButton} />
          ) : (
            <Button title={say('Open phone settings', 'फ़ोन की सेटिंग खोलें')} variant="outline" onPress={() => void Linking.openSettings().catch(() => undefined)} style={styles.phoneButton} />
          )}
        </View>
      ) : null}
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4] },
  title: {
    fontFamily: font.displaySemiBold,
    fontSize: fontSize.lg,
    lineHeight: lineHeightFor(fontSize.lg),
    color: color.ink,
    marginBottom: space[2],
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginBottom: space[3] },
  switchText: { flex: 1 },
  switchTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: color.ink },
  switchNote: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.muted, marginTop: 2 },
  phone: { marginTop: space[3], paddingTop: space[3], borderTopWidth: 1, borderTopColor: color.border },
  phoneButton: { marginTop: space[3] },
  warning: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.accent, marginTop: 2 },
});
