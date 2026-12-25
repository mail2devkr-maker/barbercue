import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { OwnerBookingFilter, OwnerInsightAction } from '@barbercue/shared';
import type { OwnerTabParamList } from '../../../navigation/OwnerNavigator';
import type { OwnerShopSection, OwnerShopStackParamList } from '../../../navigation/OwnerShopStack';

type Nav = Pick<BottomTabNavigationProp<OwnerTabParamList>, 'navigate'>;
export type BusinessPanel = NonNullable<NonNullable<OwnerShopStackParamList['OwnerBusiness']>['initialPanel']>;

/** Every page the dashboard opens, in one place. The first five are the dashboard's own menu buttons. */
export function dashboardTargets(navigation: Nav) {
  const business = (initialPanel: BusinessPanel) => navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel } });
  const bookings = (filter: OwnerBookingFilter) => navigation.navigate('OwnerBookingsTab', { filter });
  return {
    bookingsTab: () => navigation.navigate('OwnerBookingsTab', undefined),
    liveQueue: () => navigation.navigate('OwnerQueueTab'),
    manageShop: () => navigation.navigate('OwnerShopTab'),
    analytics: () => business('analytics'),
    inventory: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory' }),

    business,
    bookings,
    newBooking: () => navigation.navigate('OwnerBookingsTab', { create: true }),
    daySchedule: () => navigation.navigate('OwnerBookingsTab', { view: 'day' }),
    lowStock: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory', params: { lowStock: true } }),
    shopStatus: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerShop', params: { section: undefined } }),
    shopLocation: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerShop', params: { section: undefined, openLocation: true } }),
    shopSection: (section: OwnerShopSection) => navigation.navigate('OwnerShopTab', { screen: 'OwnerShop', params: { section } }),
    photos: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerPhotosVideos' }),
    notifications: () => navigation.navigate('OwnerAccountTab', { screen: 'Notifications', initial: false }),
    assistant: (salonId: string | null) => navigation.navigate('OwnerAccountTab', { screen: 'Assistant', initial: false, params: { salonId: salonId ?? undefined } }),
    suggestion: (action: OwnerInsightAction) => {
      switch (action) {
        case 'INVOICES': return business('invoices');
        case 'INVENTORY': return navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory', params: { lowStock: true } });
        case 'BOOKINGS': return bookings('no_show');
        case 'CANCELLATIONS': return business('cancellations');
        case 'TEAM': return business('schedule');
        case 'OFFERS': return business('offers');
        default: return business('analytics');
      }
    },
  };
}
export type DashboardTargets = ReturnType<typeof dashboardTargets>;
