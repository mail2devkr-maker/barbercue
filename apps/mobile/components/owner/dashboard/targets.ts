import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { MorningTask, OwnerBookingFilter, OwnerInsightAction } from '@barbercue/shared';
import type { OwnerTabParamList } from '../../../navigation/OwnerNavigator';
import type { OwnerShopSection, OwnerShopStackParamList } from '../../../navigation/OwnerShopStack';

type Nav = Pick<BottomTabNavigationProp<OwnerTabParamList>, 'navigate'>;
export type BusinessPanel = NonNullable<NonNullable<OwnerShopStackParamList['OwnerBusiness']>['initialPanel']>;

/**
 * Every page the dashboard opens, in one place. The first five are the dashboard's own menu buttons.
 * `initial: false` keeps Manage Shop underneath, so the page has a back arrow; `pop` goes back to it instead of
 * opening it a second time.
 */
export function dashboardTargets(navigation: Nav) {
  const shop = (params?: OwnerShopStackParamList['OwnerShop']) => navigation.navigate('OwnerShopTab', { screen: 'OwnerShop', params: { section: undefined, ...params }, pop: true });
  const business = (initialPanel: BusinessPanel) => navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel }, initial: false });
  const bookings = (filter: OwnerBookingFilter) => navigation.navigate('OwnerBookingsTab', { filter });
  return {
    bookingsTab: () => navigation.navigate('OwnerBookingsTab', undefined),
    liveQueue: () => navigation.navigate('OwnerQueueTab'),
    manageShop: () => shop(),
    analytics: () => business('analytics'),
    inventory: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory', initial: false }),

    business,
    bookings,
    newBooking: () => navigation.navigate('OwnerBookingsTab', { create: true }),
    daySchedule: () => navigation.navigate('OwnerBookingsTab', { view: 'day' }),
    lowStock: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory', params: { lowStock: true }, initial: false }),
    shopStatus: () => shop(),
    shopLocation: () => shop({ openLocation: true }),
    shopSection: (section: OwnerShopSection) => shop({ section }),
    photos: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerPhotosVideos', initial: false }),
    notifications: () => navigation.navigate('OwnerAccountTab', { screen: 'Notifications', initial: false }),
    assistant: (salonId: string | null) => navigation.navigate('OwnerAccountTab', { screen: 'Assistant', initial: false, params: { salonId: salonId ?? undefined } }),
    /** What the morning report asks the owner to do today. */
    morningTask: (task: MorningTask) => {
      switch (task) {
        case 'visit_checks': return navigation.navigate('OwnerBookingsTab', undefined);
        case 'location': return shop({ openLocation: true });
        case 'unpaid': return business('invoices');
        case 'offer': return business('offers');
        case 'win_back': return navigation.navigate('OwnerShopTab', { screen: 'OwnerCustomers', initial: false });
        case 'photos': return navigation.navigate('OwnerShopTab', { screen: 'OwnerPhotosVideos', initial: false });
        default: return navigation.navigate('OwnerShopTab', { screen: 'OwnerQrPoster', initial: false });
      }
    },
    suggestion: (action: OwnerInsightAction) => {
      switch (action) {
        case 'INVOICES': return business('invoices');
        case 'INVENTORY': return navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory', params: { lowStock: true }, initial: false });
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
