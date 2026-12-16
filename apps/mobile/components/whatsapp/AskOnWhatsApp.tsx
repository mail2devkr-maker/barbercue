import { Linking } from 'react-native';
import { whatsappLink, whatsappNumber } from '../../lib/whatsapp';
import { ActionPill } from '../ui/ActionPill';

/** FastQue's support WhatsApp, the same public number the website shows. */
export const FASTQUE_WHATSAPP = process.env.EXPO_PUBLIC_FASTQUE_WHATSAPP ?? '+919650841437';

/** App twin of the website's AskOnWhatsApp: hidden when the number can't be read. */
export function AskOnWhatsApp({ phone, text }: { phone: string | null | undefined; text: string }) {
  if (!whatsappNumber(phone)) return null;
  return <ActionPill kind="whatsapp" title="Ask on WhatsApp" onPress={() => void Linking.openURL(whatsappLink(text, phone)).catch(() => undefined)} />;
}

export function AskFastQueOnWhatsApp({ topic }: { topic?: string }) {
  const text = topic ? `Hello FastQue team, I have a question about ${topic}: ` : 'Hello FastQue team, I have a question: ';
  return <AskOnWhatsApp phone={FASTQUE_WHATSAPP} text={text} />;
}
