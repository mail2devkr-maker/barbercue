import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import type { OfferDto, OfferRecipientsDto, OfferSendResultDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { whatsappLink, whatsappNumber } from '../../lib/whatsapp';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, space } from '../../lib/theme';
import { Button, InlineError } from '../ui';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

/** App twin of the website's OfferSendPanel. */
export function OfferSendPanel({ base, offer }: { base: string; offer: OfferDto }) {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const path = `${base}/offers/${offer.id}`;
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<OfferRecipientsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    apiFetch<OfferRecipientsDto>(`${path}/recipients`)
      .then((d) => { if (active) setData(d); })
      .catch((err) => { if (active) setError(err instanceof ApiError ? err.message : 'Could not load your customers.'); });
    return () => { active = false; };
  }, [open, path]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<OfferSendResultDto>(`${path}/send`, { method: 'POST' });
      setNotice(hi ? hiText(`${result.sent} ग्राहकों को ऑफ़र भेज दिया।`) : `Offer sent to ${result.sent} customers.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the offer.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <Button title={hi ? hiText('ग्राहकों को भेजें') : 'Send to my customers'} onPress={() => setOpen(true)} />;
  return (
    <View style={styles.stack}>
      {!!error && <InlineError message={error} />}
      {!data && !error && <Text style={styles.muted}>{hi ? hiText('ग्राहक खोज रहे हैं…') : 'Finding your customers…'}</Text>}
      {data && (
        <>
          <Text style={styles.muted}>{hi ? hiText(`${data.total} ग्राहक। पहली बार प्रकाशित करने पर अपने आप जाता है; दिन में एक बार दोबारा भेज सकते हैं।`) : `${data.total} customers. Sent automatically when first published; you can send again once a day.`}</Text>
          {!!notice && <Text style={styles.muted}>{notice}</Text>}
          <Button title={busy ? '…' : hi ? hiText(`सभी ${data.total} को भेजें`) : `Send offer to all ${data.total}`} disabled={busy || data.total === 0 || notice !== null} onPress={() => void send()} />
          {data.recipients.filter((r) => whatsappNumber(r.phone)).map((r) => (
            <Button
              key={r.customerId}
              variant="outline"
              title={`${hi ? hiText('WhatsApp भेजें') : 'WhatsApp'}: ${r.name}`}
              onPress={() => void Linking.openURL(whatsappLink(`Hello ${r.name}, ${data.shopName}: ${offer.title}. Book here: https://fastque.com/${data.bookPath}`, r.phone)).catch(() => setError('Could not open WhatsApp.'))}
            />
          ))}
        </>
      )}
    </View>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  stack: { gap: space[2] },
  muted: { fontFamily: font.bodyRegular, color: color.muted, fontSize: fontSize.xs },
});
