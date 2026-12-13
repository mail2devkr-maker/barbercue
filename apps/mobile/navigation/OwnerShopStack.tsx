import { createNativeStackNavigator } from '@react-navigation/native-stack';
import OwnerShopScreen from '../screens/owner/OwnerShopScreen';
import OwnerCustomersScreen from '../screens/owner/OwnerCustomersScreen';
import OwnerCustomerDetailScreen from '../screens/owner/OwnerCustomerDetailScreen';
import OwnerInventoryScreen from '../screens/owner/OwnerInventoryScreen';
import OwnerBusinessScreen from '../screens/owner/OwnerBusinessScreen';
import OwnerSettingsScreen from '../screens/owner/OwnerSettingsScreen';
import OwnerQrPosterScreen from '../screens/owner/OwnerQrPosterScreen';
import { useLanguage } from '../lib/language-context';

export type OwnerShopStackParamList = {
  /** openLocation: opened from the Dashboard location nudge, so show the location panel. */
  OwnerShop: { openLocation?: boolean } | undefined;
  OwnerCustomers: undefined;
  OwnerCustomerDetail: { customerId: string };
  OwnerInventory: undefined;
  OwnerBusiness: { initialPanel?: 'analytics' | 'report' | 'sources' | 'team' | 'contacts' | 'demo' | 'cancellations' | 'invoices' | 'payments' | 'reviews' | 'offers' | 'verification'; openInvoiceId?: string } | undefined;
  OwnerSettings: undefined;
  OwnerQrPoster: undefined;
};

const Stack = createNativeStackNavigator<OwnerShopStackParamList>();

// Issue 1 (Manage Shop parity, mobile launch mission) — OwnerShopTab was a single flat screen;
// the owner customer CRM/ledger surface needs a real list -> detail flow, so this tab becomes a
// small native stack instead, same shape as DashboardAccountStack. Services/Chairs/Staff/Hours/
// Photos all stay on the root screen (they're forms/lists, not a drill-down flow).
export default function OwnerShopStack() {
  const { t } = useLanguage();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="OwnerShop" component={OwnerShopScreen} />
      <Stack.Screen name="OwnerInventory" component={OwnerInventoryScreen} options={{ headerShown: true, title: 'Inventory' }} />
      <Stack.Screen name="OwnerBusiness" component={OwnerBusinessScreen} options={{ headerShown: true, title: 'Business center' }} />
      <Stack.Screen name="OwnerSettings" component={OwnerSettingsScreen} options={{ headerShown: true, title: 'Shop settings' }} />
      <Stack.Screen name="OwnerQrPoster" component={OwnerQrPosterScreen} options={{ headerShown: true, title: 'Shop QR poster' }} />
      <Stack.Screen name="OwnerCustomers" component={OwnerCustomersScreen} options={{ headerShown: true, title: t.customersLabel }} />
      <Stack.Screen
        name="OwnerCustomerDetail"
        component={OwnerCustomerDetailScreen}
        options={{ headerShown: true, title: t.customerLabel }}
      />
    </Stack.Navigator>
  );
}
