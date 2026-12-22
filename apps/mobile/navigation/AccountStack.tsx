import { createNativeStackNavigator } from '@react-navigation/native-stack';
import AccountScreen from '../screens/AccountScreen';
import StyleAdvisorScreen from '../screens/StyleAdvisorScreen';
import StyleGalleryScreen from '../screens/StyleGalleryScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CustomerDashboardScreen from '../screens/CustomerDashboardScreen';
import RecentlyViewedScreen from '../screens/RecentlyViewedScreen';
import MyReviewsScreen from '../screens/MyReviewsScreen';
import MyProfileScreen from '../screens/MyProfileScreen';
import CreditsHistoryScreen from '../screens/CreditsHistoryScreen';
import RegisterShopScreen from '../screens/RegisterShopScreen';
import AssistantScreen from '../screens/AssistantScreen';
import IssueDropBoxScreen from '../screens/IssueDropBoxScreen';
import { isCustomerActivityType } from '@barbercue/shared';
import { useStackOptions } from './screenOptions';
import { HomeHeaderButton } from './HomeHeaderButton';
import { useLanguage } from '../lib/language-context';
import { isCreditsEnabled } from '../lib/feature-flags';
import type { AccountStackParamList } from './types';

const Stack = createNativeStackNavigator<AccountStackParamList>();

// Customer Account tab: customer notifications only (bookings, queue, credits, reviews).
function CustomerNotificationsScreen() {
  return <NotificationsScreen onlyTypes={isCustomerActivityType} />;
}

export default function AccountStack() {
  const stackOptions = useStackOptions();
  const { t } = useLanguage();
  return (
    // Every header follows the theme (no light native default above a dark screen — owner video, 3 Dec).
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen name="Account" component={AccountScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Assistant" component={AssistantScreen} options={{ title: 'FastQue Assistant' }} />
      <Stack.Screen
        name="StyleAdvisor"
        component={StyleAdvisorScreen}
        options={{ ...stackOptions, title: t.aiStyleAdvisor, headerRight: () => <HomeHeaderButton /> }}
      />
      <Stack.Screen
        name="StyleGallery"
        component={StyleGalleryScreen}
        options={{ ...stackOptions, title: 'AI Style Gallery', headerRight: () => <HomeHeaderButton /> }}
      />
      <Stack.Screen name="Notifications" component={CustomerNotificationsScreen} options={{ title: t.notifications }} />
      <Stack.Screen name="CustomerDashboard" component={CustomerDashboardScreen} options={{ title: t.tabAccount === 'Account' ? 'Dashboard' : t.tabAccount }} />
      <Stack.Screen name="RecentlyViewed" component={RecentlyViewedScreen} options={{ title: 'Recently viewed' }} />
      <Stack.Screen name="MyProfile" component={MyProfileScreen} options={{ title: 'My profile' }} />
      <Stack.Screen name="MyReviews" component={MyReviewsScreen} options={{ title: 'My reviews' }} />
      <Stack.Screen name="IssueDropBox" component={IssueDropBoxScreen} options={{ title: 'Issue DropBox' }} />
      {/* Google Play release gate (see lib/feature-flags.ts): the route itself is unregistered in
          the production build, not just hidden from menus — navigation.navigate('CreditsHistory')
          from anywhere (a stray link, a queued notification replay) has nowhere to go.
          CreditsHistoryScreen already renders a dark PremiumScreen body; without this header
          override it would fall back to the native-stack light default, leaving a light bar above
          a dark screen (Notifications/RegisterShop keep the default here since their bodies are
          still the legacy cream Screen wrapper, unchanged in this pass). */}
      {isCreditsEnabled() && (
        <Stack.Screen name="CreditsHistory" component={CreditsHistoryScreen} options={{ ...stackOptions, title: t.fastQueCreditsLabel }} />
      )}
      <Stack.Screen name="RegisterShop" component={RegisterShopScreen} options={{ title: t.registerShopTitle }} />
    </Stack.Navigator>
  );
}
