import { StyleSheet, Text } from 'react-native';
import { Role, readsHindi } from '@barbercue/shared';
import { AccountDeletionRequestCard } from '../components/account/AccountDeletionRequestCard';
import { CustomerDeleteAccountCard } from '../components/account/CustomerDeleteAccountCard';
import { SignedInDevicesCard, useSignedInDevices } from '../components/account/SignedInDevices';
import { Screen } from '../components/ui';
import { useAuth } from '../lib/auth-context';
import { hiText } from '../lib/hi-text';
import { useLanguage } from '../lib/language-context';
import { font, fontSize, space } from '../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';

/**
 * Signed-in devices and account deletion, one step away from the Account page so neither is pressed by
 * mistake (owner, 26 Dec). The app stores require deletion to stay reachable inside the app: keep the link.
 */
export default function SecurityScreen() {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const { user } = useAuth();
  const devices = useSignedInDevices();
  const isCustomerOnly = user?.roles.length === 1 && user.roles[0] === Role.CUSTOMER;
  return (
    <Screen refreshing={devices.refreshing} onRefresh={devices.refresh}>
      <Text style={styles.hint}>
        {readsHindi(language)
          ? hiText('आपका अकाउंट इन डिवाइस पर खुला है। फ़ोन खो जाए या कोई डिवाइस आपका न हो, तो उसे साइन आउट कर दें।')
          : 'Your account is open on these devices. Sign out a lost phone or any device you do not know.'}
      </Text>
      <SignedInDevicesCard devices={devices} />
      {user && (isCustomerOnly ? <CustomerDeleteAccountCard /> : <AccountDeletionRequestCard />)}
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  hint: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted, lineHeight: 20, marginTop: space[4], marginBottom: space[4] },
});
