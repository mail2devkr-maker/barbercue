import { Component, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { StackActions, useIsFocused, useNavigation, useNavigationState, useRoute, type ParamListBase, type RouteProp } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import AssistantScreen from '../screens/AssistantScreen';
import GuestQueueStatusScreen from '../screens/GuestQueueStatusScreen';
import StyleAdvisorScreen from '../screens/StyleAdvisorScreen';
import StyleGalleryScreen from '../screens/StyleGalleryScreen';
import { AssistantFab } from '../components/assistant/AssistantFab';
import { useAuth } from '../lib/auth-context';
import { takePendingCustomerDestination } from '../lib/customer-navigation-intent';
import { useLanguage } from '../lib/language-context';
import { subscribeToCustomerBookingPushNavigation, subscribeToCustomerChatPushNavigation } from '../lib/push-navigation';
import { subscribeQueueArrivalNavigation } from '../lib/queue-push-navigation';
import { isLeftOut, nativeScreenFor, siteHrefFor } from '../lib/site-routes';
import { SitePage, type SiteNavigation } from '../site/SitePage';
import { navigationRef } from './navigation-ref';
import { useStackOptions } from './screenOptions';

/**
 * Everything a guest or a customer sees: the website's own pages, so app and mobile website are the
 * same page by page. One navigator for both, because signing in is just another page, as on the website.
 */
type SiteParams = { Site: { href: string } } & ParamListBase;
const Stack = createNativeStackNavigator<SiteParams>();

/** Names other parts of the app still use to open a page; each is turned into its website address. */
const OLDER = ['HomeTab', 'SearchTab', 'BookingsTab', 'QueueTab', 'AccountTab', 'GuestBrowse', 'RoleSelect', 'CustomerLogin', 'OwnerStaffLogin', 'EmployeeLogin', 'OwnerRegister', 'PasswordRecovery',
  'CustomerDashboard', 'SalonSearch', 'SalonProfile', 'MyBookings', 'BookingDetail', 'QueueHome', 'Account', 'Notifications'] as const;
const OWN: readonly string[] = ['Assistant', 'StyleAdvisor', 'StyleGallery'];

/** Pages far below the one on screen are taken down; they are built again on the way back. */
const KEPT = 3;

function SiteScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SiteParams>>();
  const route = useRoute<RouteProp<SiteParams, 'Site'>>();
  const focused = useIsFocused();
  const above = useNavigationState((state) => state.routes.length - 1 - state.routes.findIndex((r) => r.key === route.key));
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  const site = useMemo<SiteNavigation>(() => ({
    open: (href, how) => {
      if (isLeftOut(href)) return;
      const own = nativeScreenFor(href.split(/[?#]/)[0], signedIn);
      const [name, params] = own ? [own, undefined] : ['Site', { href }];
      navigation.dispatch(how === 'push' ? StackActions.push(name, params) : StackActions.replace(name, params));
    },
    back: () => { if (!navigation.canGoBack()) return false; navigation.goBack(); return true; },
  }), [navigation, signedIn]);
  if (above >= KEPT) return <View style={{ flex: 1 }} />;
  return <SitePage href={route.params.href} navigation={site} focused={focused} />;
}

function OlderScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SiteParams>>();
  const route = useRoute<RouteProp<ParamListBase>>();
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  useEffect(() => {
    let name = route.name;
    let params = route.params as Record<string, unknown> | undefined;
    // "Tab, then a screen inside it".
    while (params && typeof params.screen === 'string') { name = params.screen; params = params.params as Record<string, unknown> | undefined; }
    if (OWN.includes(name)) navigation.replace(name, params); else navigation.replace('Site', { href: siteHrefFor(name, params, signedIn) });
  }, [navigation, route, signedIn]);
  return <View style={{ flex: 1 }} />;
}

/** Opens what a tapped notification, or a choice made before signing in, asked for. */
function Requests() {
  const { status } = useAuth();
  const show = useCallback((href: string) => {
    if (!navigationRef.isReady()) return false;
    navigationRef.dispatch(StackActions.push('Site', { href }));
    return true;
  }, []);
  useEffect(() => {
    if (status === 'authenticated') {
      const ends = [
        subscribeToCustomerBookingPushNavigation((p) => show(siteHrefFor('BookingDetail', { bookingId: p.bookingId }, true))),
        subscribeToCustomerChatPushNavigation((p) => show(siteHrefFor('Conversation', { conversationId: p.conversationId }, true))),
        subscribeQueueArrivalNavigation('customer', () => show('/account/live-queue')),
      ];
      const wish = takePendingCustomerDestination();
      if (wish) show(wish.kind === 'credits' ? '/account/rewards' : '/dashboard/register-shop');
      return () => { ends.forEach((end) => { end(); }); };
    }
    return subscribeQueueArrivalNavigation('guest', (p) => {
      if (!navigationRef.isReady()) return false;
      // The screen needs the ticket kept on this phone and checks it with the server.
      navigationRef.navigate('GuestQueueStatus', { salonId: p.salonId, entryId: p.queueEntryId });
      return true;
    });
  }, [status, show]);
  return null;
}

export default function SiteNavigator() {
  const { status } = useAuth();
  const { t } = useLanguage();
  const stackOptions = useStackOptions();
  const signedIn = status === 'authenticated';
  const own = { ...stackOptions, headerShown: true };
  return (
    <>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Site" component={SiteScreen} initialParams={{ href: signedIn ? '/account' : '/' }} />
        <Stack.Screen name="Assistant" component={AssistantScreen as never} options={{ ...own, title: 'FastQue Assistant' }} />
        <Stack.Screen name="StyleAdvisor" component={StyleAdvisorScreen as never} options={{ ...own, title: t.aiStyleAdvisor }} />
        <Stack.Screen name="StyleGallery" component={StyleGalleryScreen as never} options={{ ...own, title: 'AI Style Gallery' }} />
        <Stack.Screen name="GuestQueueStatus" component={GuestQueueStatusScreen as never} options={{ ...own, title: 'Your Live Queue' }} />
        {OLDER.map((name) => <Stack.Screen key={name} name={name} component={OlderScreen} options={{ animation: 'none' }} />)}
      </Stack.Navigator>
      <Requests />
      {signedIn ? <AssistantFab includeBottomInset onOpen={() => navigationRef.dispatch(StackActions.push('Assistant'))} /> : null}
    </>
  );
}

/** If the website's pages cannot be shown at all, the app's earlier screens take over. */
export class SiteOrEarlier extends Component<{ earlier: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.warn('[site] falling back to the earlier screens', error); }
  render() { return this.state.failed ? this.props.earlier : this.props.children; }
}
