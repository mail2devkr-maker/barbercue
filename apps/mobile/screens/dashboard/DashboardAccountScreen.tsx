import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { StyleSheet, Text, View } from 'react-native';
import { Role, type UiStrings, readsHindi } from '@barbercue/shared';
import { useAuth } from '../../lib/auth-context';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, space } from '../../lib/theme';
import { Screen, SectionHeader, Card, Button, LanguageSwitcher } from '../../components/ui';
import { AppearanceCard } from '../../components/AppearanceCard';
import { AssistantEntry } from '../../components/assistant/AssistantEntry';
import { useOptionalSalon } from '../../lib/salon-context';
import type { DashboardAccountStackParamList } from '../../navigation/DashboardAccountStack';
import { TabBackButton } from '../../components/TabBackButton';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';
import { useTipsOn } from '../../lib/tips';

function roleLabel(t: UiStrings, role: string): string {
  const labels: Record<string, string> = {
    [Role.CUSTOMER]: t.roleCustomerLabel,
    [Role.SALON_STAFF]: t.roleStaffLabel,
    [Role.SALON_OWNER]: t.roleOwnerLabel,
    [Role.PLATFORM_ADMIN]: t.roleAdminLabel,
  };
  return labels[role] ?? role;
}

// Same read-only auth/me + auth/sessions pattern as the customer AccountScreen — MeResponse and
// the sessions endpoints are role-agnostic, so this is genuinely the same account underneath.
//
// Build 9 physical-device root cause fix: this screen — the ONLY Account surface an owner or
// staff member ever reaches (see DashboardAccountStack) — previously had no language switcher at
// all. The customer-only AccountScreen was the sole place PATCH auth/language was ever reachable,
// so an owner had no durable way to select Hindi; the voice/push code downstream was already
// correctly reading user.preferredLanguage, it just could never become anything but the default.
export default function DashboardAccountScreen() {
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<NativeStackNavigationProp<DashboardAccountStackParamList>>();
  const selectedSalonId = useOptionalSalon()?.selectedSalonId ?? null;
  const { user, logout } = useAuth();
  const { t, language } = useLanguage();
  const tips = useTipsOn();

  return (
    <Screen>
      <TabBackButton />
      <SectionHeader eyebrow={t.tabAccount} title={t.yourAccount} />
      {/* Its own row: beside the title the third language ran off the edge of the phone. */}
      <View style={styles.languages}>
        <LanguageSwitcher />
      </View>

      <AssistantEntry onPress={() => navigation.navigate('Assistant', { salonId: selectedSalonId ?? undefined })} />
      <View style={styles.links}>
        {tips && selectedSalonId && <Button title={readsHindi(language) ? hiText('मेरी टिप') : 'My Tips'} variant="outline" onPress={() => navigation.navigate('MyTips')} />}
        <Button title={readsHindi(language) ? hiText('मेरी प्रोफ़ाइल') : 'My profile'} variant="outline" onPress={() => navigation.navigate('MyProfile')} />
        {user?.roles.includes(Role.SALON_OWNER) && (
          <Button title={readsHindi(language) ? hiText('बुकिंग की आवाज़ और क्षेत्रीय घोषणाएँ') : 'Booking voice & regional announcements'} variant="outline" onPress={() => navigation.navigate('BookingVoice')} />
        )}
        <Button title={readsHindi(language) ? hiText('सुरक्षा') : 'Security'} variant="outline" onPress={() => navigation.navigate('Security')} />
        <Button title={readsHindi(language) ? hiText('Issue DropBox — समस्या बताएँ') : 'Issue DropBox — report a problem'} variant="outline" onPress={() => navigation.navigate('IssueDropBox')} />
      </View>

      <AppearanceCard />

      <Card style={styles.card}>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t.email}</Text>
          <Text style={styles.fieldValue}>{user?.email ?? t.notSet}</Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t.phone}</Text>
          <Text style={styles.fieldValue}>{user?.phone ?? t.notSet}</Text>
        </View>
        <View style={[styles.fieldRow, styles.fieldRowLast]}>
          <Text style={styles.fieldLabel}>{t.accountType}</Text>
          <Text style={styles.fieldValue}>{user?.roles.map((r) => roleLabel(t, r)).join(', ') ?? '—'}</Text>
        </View>
      </Card>

      <Button title={t.signOutThisDevice} variant="secondary" onPress={() => void logout()} style={styles.logoutButton} />
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  languages: { flexDirection: 'row', marginBottom: space[4] },
  links: { gap: space[2], marginBottom: space[4] },
  card: { marginBottom: space[4] },
  fieldRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space[3], borderBottomWidth: 1, borderBottomColor: color.border },
  fieldRowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  fieldLabel: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: color.muted },
  fieldValue: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  logoutButton: { marginTop: space[2] },
});
