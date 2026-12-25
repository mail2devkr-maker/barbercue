import { Screen } from '../../components/ui';
import { OwnerVoiceSettingsCard } from '../../components/owner/OwnerVoiceSettingsCard';

/** Where an owner picks the voice that speaks new bookings. Opened from the menu and from the Account tab. */
export default function OwnerBookingVoiceScreen() {
  return (
    <Screen>
      <OwnerVoiceSettingsCard />
    </Screen>
  );
}
