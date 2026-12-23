import { navigationRef } from '../navigation/navigation-ref';
import type { AccountStackParamList } from '../navigation/types';

/** Opens a page of the customer's Account tab from anywhere, with the Account page behind it for Back. */
export function openCustomerScreen<K extends keyof AccountStackParamList>(screen: K, params?: AccountStackParamList[K]): boolean {
  if (!navigationRef.isReady()) return false;
  (navigationRef.navigate as (tab: string, to: object) => void)('AccountTab', { screen, params, initial: false });
  return true;
}
