import { useEffect, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { SLOT_WAITS_PATH, type SlotWaitDto } from '@barbercue/shared';
import { ApiError, apiFetch } from '../lib/api';
import { useGo } from './go';
import { useLook } from './look';
import { Go, T, Wrong } from './parts';
import { useSay } from './say';

/** "Tell me when a time opens", below the times of a day that has taken ones. Same as the website's box. */
export function SlotWait({ salonId, date, serviceIds, staffId, signedIn, loginHref, style }: {
  salonId: string;
  date: string;
  serviceIds: string[];
  staffId: string | null;
  signedIn: boolean;
  /** Signing in comes back to this day. */
  loginHref: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const [waits, setWaits] = useState<SlotWaitDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) return undefined;
    let gone = false;
    apiFetch<SlotWaitDto[]>(`${SLOT_WAITS_PATH}?salonId=${salonId}`).then((list) => { if (!gone) setWaits(list); }).catch(() => undefined);
    return () => { gone = true; };
  }, [salonId, signedIn]);
  useEffect(() => setError(null), [date, staffId]);

  const others = waits.filter((w) => w.date !== date);
  // Another service or barber than before is a new wish: asking again replaces the old one for this day.
  const mine = waits.find((w) => w.date === date && w.staffId === staffId && w.serviceIds.length === serviceIds.length && serviceIds.every((id) => w.serviceIds.includes(id)));
  const run = async (work: () => Promise<SlotWaitDto[]>) => {
    setBusy(true);
    setError(null);
    try {
      setWaits(await work());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : say('That did not work. Please try again.', 'यह नहीं हो सका। कृपया फिर कोशिश करें।'));
    } finally {
      setBusy(false);
    }
  };
  const join = () => run(async () => [...others, await apiFetch<SlotWaitDto>(SLOT_WAITS_PATH, { method: 'POST', body: JSON.stringify({ salonId, date, serviceIds, ...(staffId ? { staffId } : {}) }) })]);
  const leave = (id: string) => run(async () => { await apiFetch<void>(`${SLOT_WAITS_PATH}/${id}`, { method: 'DELETE' }); return others; });

  return (
    <View style={style}>
      <T size={20} weight={700} accessibilityRole="header">{mine ? say('You are on the list', 'आप सूची में हैं') : say('No time that suits you?', 'कोई समय ठीक नहीं लगा?')}</T>
      <T color={look.mut} style={{ marginTop: 6 }}>
        {mine
          ? say('If a time opens on this day, we send you a message. The first to book gets it.', 'इस दिन कोई समय खुला, तो हम आपको संदेश भेजेंगे। जो पहले बुक करेगा, उसे मिलेगा।')
          : say('If someone cancels or moves a booking on this day, we can tell you.', 'इस दिन कोई अपनी बुकिंग रद्द करे या बदले, तो हम आपको बता सकते हैं।')}
      </T>
      {error ? <Wrong text={error} style={{ marginTop: 12 }} /> : null}
      {mine
        ? <Go plain title={say('Leave the list', 'सूची से हटें')} busy={busy} onPress={() => void leave(mine.id)} style={{ marginTop: 14 }} />
        : signedIn
          ? <Go plain icon="bell" title={say('Tell me when a time opens', 'समय खुले तो मुझे बताएँ')} busy={busy} onPress={() => void join()} style={{ marginTop: 14 }} />
          : <Go plain title={say('Sign in to be told', 'बताए जाने के लिए साइन इन करें')} onPress={() => go(loginHref)} style={{ marginTop: 14 }} />}
    </View>
  );
}
