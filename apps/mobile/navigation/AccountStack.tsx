import { createNativeStackNavigator } from '@react-navigation/native-stack';
import AccountScreen from '../screens/AccountScreen';
import StyleAdvisorScreen from '../screens/StyleAdvisorScreen';
import StyleGalleryScreen from '../screens/StyleGalleryScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CustomerDashboardScreen from '../screens/CustomerDashboardScreen';
import RecentlyViewedScreen from '../screens/RecentlyViewedScreen';
import MyReviewsScreen from '../screens/MyReviewsScreen';
import TipScreen from '../screens/tips/TipScreen';
import TipsGivenScreen from '../screens/tips/TipsGivenScreen';
import MyProfileScreen from '../screens/MyProfileScreen';
import CreditsHistoryScreen from '../screens/CreditsHistoryScreen';
import RegisterShopScreen from '../screens/RegisterShopScreen';
import AssistantScreen from '../screens/AssistantScreen';
import IssueDropBoxScreen from '../screens/IssueDropBoxScreen';
import MessagesScreen from '../screens/MessagesScreen';
import ConversationScreen from '../screens/ConversationScreen';
import JobsScreen from '../screens/jobs/JobsScreen';
import JobSearchScreen from '../screens/jobs/JobSearchScreen';
import JobDetailScreen from '../screens/jobs/JobDetailScreen';
import ProfessionalsScreen, { ProfessionalDetailScreen } from '../screens/jobs/ProfessionalsScreen';
import JobRegisterScreen from '../screens/jobs/JobRegisterScreen';
import JobProfileScreen, { JobResumeScreen } from '../screens/jobs/JobProfileScreen';
import ShiftCodeScreen from '../screens/jobs/ShiftCodeScreen';
import HomeServicesScreen from '../screens/home-services/HomeServicesScreen';
import HomeSearchScreen, { HomeProfessionalScreen } from '../screens/home-services/HomeSearchScreen';
import HomeBookingScreen from '../screens/home-services/HomeBookingScreen';
import HomeTrackingScreen from '../screens/home-services/HomeTrackingScreen';
import HomeAccountScreen from '../screens/home-services/HomeAccountScreen';
import HomeCommunityScreen from '../screens/home-services/HomeCommunityScreen';
import { isCustomerActivityType, readsHindi } from '@barbercue/shared';
import { useStackOptions } from './screenOptions';
import { HomeHeaderButton } from './HomeHeaderButton';
import { useLanguage } from '../lib/language-context';
import { isCreditsEnabled, isTipsEnabled } from '../lib/feature-flags';
import type { AccountStackParamList } from './types';
import SecurityScreen from '../screens/SecurityScreen';
import { hiText } from '../lib/hi-text';

const Stack = createNativeStackNavigator<AccountStackParamList>();

// Customer Account tab: customer notifications only (bookings, queue, credits, reviews).
function CustomerNotificationsScreen() {
  return <NotificationsScreen onlyTypes={isCustomerActivityType} />;
}

export default function AccountStack() {
  const stackOptions = useStackOptions();
  const { t, language } = useLanguage();
  const L = (en: string, hi: string) => (readsHindi(language) ? hiText(hi) : en);
  return (
    // Every header follows the theme (no light native default above a dark screen — owner video, 3 Dec).
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen name="Account" component={AccountScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Assistant" component={AssistantScreen} options={{ title: 'FastQue Assistant' }} />
      <Stack.Screen name="Security" component={SecurityScreen} options={{ title: L('Security', 'सुरक्षा') }} />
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
      {isTipsEnabled() && <Stack.Screen name="Tip" component={TipScreen} options={{ title: L('Tip your stylist', 'अपने स्टाइलिस्ट को टिप दें') }} />}
      {isTipsEnabled() && <Stack.Screen name="TipsGiven" component={TipsGivenScreen} options={{ title: L('My Tips Given', 'मेरी दी हुई टिप') }} />}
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
      <Stack.Screen name="Messages" component={MessagesScreen} options={{ title: L('Messages', 'संदेश') }} />
      <Stack.Screen name="Conversation" component={ConversationScreen} options={{ title: L('Chat', 'चैट') }} />
      <Stack.Screen name="Jobs" component={JobsScreen} options={{ title: L('Jobs', 'नौकरियाँ') }} />
      <Stack.Screen name="JobSearch" component={JobSearchScreen} options={{ title: L('Find a job', 'नौकरी खोजें') }} />
      <Stack.Screen name="JobDetail" component={JobDetailScreen} options={{ title: L('Job', 'नौकरी') }} />
      <Stack.Screen name="Professionals" component={ProfessionalsScreen} options={{ title: L('Professionals', 'प्रोफ़ेशनल') }} />
      <Stack.Screen name="ProfessionalDetail" component={ProfessionalDetailScreen} options={{ title: L('Professional', 'प्रोफ़ेशनल') }} />
      <Stack.Screen name="JobRegister" component={JobRegisterScreen} options={{ title: L('My job profile', 'मेरी जॉब प्रोफ़ाइल') }} />
      <Stack.Screen name="JobProfile" component={JobProfileScreen} options={{ title: L('My job profile', 'मेरी जॉब प्रोफ़ाइल') }} />
      <Stack.Screen name="JobResume" component={JobResumeScreen} options={{ title: L('Résumé', 'रेज़्यूमे') }} />
      <Stack.Screen name="ShiftCode" component={ShiftCodeScreen} options={{ title: L('Shift code', 'शिफ़्ट कोड') }} />
      <Stack.Screen name="HomeServices" component={HomeServicesScreen} options={{ title: L('Home services', 'घर पर सेवा') }} />
      <Stack.Screen name="HomeSearch" component={HomeSearchScreen} options={{ title: L('Find professionals', 'प्रोफ़ेशनल खोजें') }} />
      <Stack.Screen name="HomeProfessional" component={HomeProfessionalScreen} options={{ title: L('Professional', 'प्रोफ़ेशनल') }} />
      <Stack.Screen name="HomeBooking" component={HomeBookingScreen} options={{ title: L('Book a home service', 'घर पर सेवा बुक करें') }} />
      <Stack.Screen name="HomeTracking" component={HomeTrackingScreen} options={{ title: L('Home booking', 'घर की बुकिंग') }} />
      <Stack.Screen name="HomeAccount" component={HomeAccountScreen} options={{ title: L('My home bookings', 'मेरी घर की बुकिंग') }} />
      <Stack.Screen name="HomeCommunity" component={HomeCommunityScreen} options={{ title: L('FastQue Home Community', 'FastQue Home Community') }} />
    </Stack.Navigator>
  );
}
