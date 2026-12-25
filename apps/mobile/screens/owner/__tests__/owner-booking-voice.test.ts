import { readFileSync } from 'fs';
import { join } from 'path';

// The voice setting once sat only on a screen owners never open. It must stay within an owner's reach.
const read = (file: string) => readFileSync(join(__dirname, '../../..', file), 'utf8');

test('an owner can reach the booking voice from the menu and from the Account tab', () => {
  expect(read('navigation/DashboardAccountStack.tsx')).toMatch(/name="BookingVoice" component=\{OwnerBookingVoiceScreen\}/);
  expect(read('navigation/OwnerNavigator.tsx')).toMatch(/key: 'booking-voice'.*screen: 'BookingVoice'/);
  expect(read('screens/dashboard/DashboardAccountScreen.tsx')).toMatch(/SALON_OWNER\) && \(\s*<Button.*navigate\('BookingVoice'\)/);
  expect(read('screens/owner/OwnerBookingVoiceScreen.tsx')).toContain('<OwnerVoiceSettingsCard />');
});
