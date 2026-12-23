import { createNativeStackNavigator } from '@react-navigation/native-stack';
import DashboardAccountScreen from '../screens/dashboard/DashboardAccountScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import AssistantScreen from '../screens/AssistantScreen';
import IssueDropBoxScreen from '../screens/IssueDropBoxScreen';
import MyProfileScreen from '../screens/MyProfileScreen';
import { useLanguage } from '../lib/language-context';
import { useStackOptions } from './screenOptions';

export type DashboardAccountStackParamList = {
  DashboardAccount: undefined;
  Notifications: undefined;
  Assistant: { salonId?: string } | undefined;
  IssueDropBox: undefined;
  MyProfile: undefined;
};

const Stack = createNativeStackNavigator<DashboardAccountStackParamList>();

// Issue 7 (mobile stabilization mission) — NotificationsScreen already existed (list, unread/read,
// mark-read, mark-all-read, pull-to-refresh) but was only ever registered on the customer
// AccountStack; Owner and Staff had no route to it at all, despite both already badging an unread
// count on their Account tab icon (see OwnerNavigator/StaffNavigator's tabBarBadge). Shared by both
// navigators' Account tab rather than declared twice, since they show the exact same two screens.
export default function DashboardAccountStack() {
  const { t } = useLanguage();
  const stackOptions = useStackOptions();
  return (
    // Headers follow the theme (no light native default above a dark screen).
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen name="DashboardAccount" component={DashboardAccountScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: t.notifications }} />
      <Stack.Screen name="Assistant" component={AssistantScreen} options={{ title: 'FastQue Assistant' }} />
      <Stack.Screen name="IssueDropBox" component={IssueDropBoxScreen} options={{ title: 'Issue DropBox' }} />
      <Stack.Screen name="MyProfile" component={MyProfileScreen} options={{ title: 'My profile' }} />
    </Stack.Navigator>
  );
}
