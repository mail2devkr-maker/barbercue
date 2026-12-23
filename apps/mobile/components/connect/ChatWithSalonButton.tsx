import { useState } from 'react';
import { connectApi, connectErrorText } from '../../lib/connect';
import { useLanguage } from '../../lib/language-context';
import { openCustomerScreen } from '../../lib/open-customer-screen';
import { Btn, Note } from '../owner/kit';
import { hiText } from '../../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

type Target = { bookingId: string } | { queueEntryId: string } | { homeBookingCode: string };

/** "Chat with Salon" for a booking, a live queue visit or a home booking. The server checks that it is the customer's own. */
export function ChatWithSalonButton({ target, label }: { target: Target; label?: string }) {
  const hi = readsHindi(useLanguage().language);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await connectApi<{ id: string }>('me/conversations', 'POST', target);
      openCustomerScreen('Conversation', { conversationId: r.id });
    } catch (e) {
      setError(connectErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Btn label={`💬 ${label ?? (hi ? hiText('सैलून से चैट करें') : 'Chat with Salon')}`} disabled={busy} onPress={() => void open()} />
      {error && <Note tone="bad" text={error} />}
    </>
  );
}
