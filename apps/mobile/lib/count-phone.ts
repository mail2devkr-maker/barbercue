import { Platform } from 'react-native';
import { SITE_METRICS_PATHS } from '@barbercue/shared';
import { getApiBaseUrl } from './api';
import { getItem, setItem } from './secure-storage';

const KEY = 'fastque_phone_counted';

/**
 * Tells the server once for each phone that the app was opened on it, for the count on the admin
 * dashboard. Only "android" or "ios" is sent: not through apiFetch, which would add the person's
 * sign-in. When it does not get through, the next start tries again.
 */
export async function countPhone(): Promise<void> {
  if (__DEV__ || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return;
  try {
    if (await getItem(KEY)) return;
    const res = await fetch(`${getApiBaseUrl()}/${SITE_METRICS_PATHS.siteMetrics}/${SITE_METRICS_PATHS.appPhones}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: Platform.OS }),
    });
    if (res.ok) await setItem(KEY, '1');
  } catch {
    // Counting must never disturb the app.
  }
}
