import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { apiFetch } from '../../lib/api';
import { onTipOffer, tipsOn, useTipWords } from '../../lib/tips';
import { whatsappLink } from '../../lib/whatsapp';
import { Btn, PageSheet, Txt } from '../owner/kit';
import { QrMatrixView } from '../owner/QrMatrixView';

interface ShopLink { url: string; names: string[] }

/** The tipping QR right after a completed service, for the customer to scan. Nothing opens when the visit cannot be tipped. */
export function TipOfferHost() {
  const { t, w } = useTipWords();
  const [link, setLink] = useState<ShopLink | null>(null);
  useEffect(
    () =>
      onTipOffer(({ salonId, queueEntryId }) => {
        void tipsOn()
          .then((on) => (on ? apiFetch<{ link: ShopLink | null }>(`tips/salons/${salonId}/link?queueEntryId=${queueEntryId}`) : null))
          .then((r) => setLink(r?.link ?? null), () => undefined);
      }),
    [],
  );
  if (!link) return null;
  const text = w(
    `Thank you for visiting! If you wish, you can tip ${link.names.join(' & ')} here: ${link.url}`,
    `आने के लिए धन्यवाद! चाहें तो ${link.names.join(' और ')} को यहाँ टिप दे सकते हैं: ${link.url}`,
  );
  return (
    <PageSheet visible title={w('Service completed', 'सर्विस पूरी हुई')} onClose={() => setLink(null)}>
      <View style={{ alignItems: 'center', gap: 12 }}>
        <Txt kind="strong">{t('invite')}</Txt>
        <Txt>{link.names.join(', ')}</Txt>
        <QrMatrixView value={link.url.replace('#', '?at=bill#')} label={w('Tipping page of this visit', 'इस विज़िट का टिप पेज')} size={260} />
        <Txt kind="muted">{w('The customer scans this with their phone. Tipping is their choice; please do not ask twice.', 'ग्राहक इसे अपने फ़ोन से स्कैन करते हैं। टिप देना उनकी मर्ज़ी है; दोबारा न कहें।')}</Txt>
        <Btn label={w('Send on WhatsApp', 'WhatsApp पर भेजें')} onPress={() => void Linking.openURL(whatsappLink(text)).catch(() => undefined)} />
        <Btn kind="primary" label={w('Done', 'हो गया')} onPress={() => setLink(null)} />
      </View>
    </PageSheet>
  );
}
