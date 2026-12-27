import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CONCIERGE_HANDOVER_LABEL, type ConciergeChatDto, type ConciergeState, readsHindi } from '@barbercue/shared';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';
import { cgApi } from '../../lib/concierge';
import { connectErrorText, whenLabel } from '../../lib/connect';
import { newIdempotencyKey } from '../../lib/idempotency';
import { useSalon } from '../../lib/salon-context';
import { useLanguage } from '../../lib/language-context';
import { hiText } from '../../lib/hi-text';
import { radius, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Screen } from '../../components/ui';
import { base, Btn, Input, Loading, Note, Row, Txt } from '../../components/owner/kit';

type Thread = ConciergeChatDto & { channel: string; reason: string | null; windowOpen: boolean };
type Props = NativeStackScreenProps<OwnerShopStackParamList, 'OwnerConciergeChat'>;

/** One customer chat. While the owner answers, the assistant is silent; the server enforces it. */
export default function OwnerConciergeChatScreen({ route }: Props) {
  const { selectedSalonId } = useSalon();
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const L = (en: string, h: string) => (hi ? hiText(h) : en);
  const s = useThemedStyles(makeStyles);
  const path = `salons/${selectedSalonId}/inbox/${route.params.conversationId}`;
  const [t, setT] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The same id is used again if sending fails, so a second press cannot send twice.
  const sendId = useRef(newIdempotencyKey());
  const list = useRef<ScrollView>(null);

  const load = useCallback(() => cgApi<Thread>(path).then((r) => { setT(r); setError(null); }).catch((e) => setError(connectErrorText(e))), [path]);
  useFocusEffect(useCallback(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]));

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); await load(); return true; } catch (e) { setError(connectErrorText(e)); return false; } finally { setBusy(false); }
  };
  const state = (v: ConciergeState) => void run(() => cgApi(`${path}/state`, 'POST', { state: v }));
  const send = async () => {
    if (await run(() => cgApi(`${path}/reply`, 'POST', { text: text.trim(), clientMessageId: sendId.current }))) { setText(''); sendId.current = newIdempotencyKey(); }
  };
  if (!t) return <Screen edges={['bottom']} contentStyle={base.page}>{error ? <Note text={error} tone="bad" /> : <Loading />}</Screen>;
  const why = t.reason ? CONCIERGE_HANDOVER_LABEL[t.reason] : null;
  const closed = t.channel === 'WHATSAPP' && !t.windowOpen;

  return (
    <Screen scroll={false} edges={['bottom']} contentStyle={s.screen}>
      <View style={s.bar}>
        <Txt kind="strong">{t.state === 'AI' ? L('The assistant is answering', 'असिस्टेंट जवाब दे रहा है') : t.state === 'HUMAN' ? L('You are answering', 'आप जवाब दे रहे हैं') : L('Closed', 'बंद')}</Txt>
        {!!why && <Txt kind="muted">{L(why.en, why.hi)}</Txt>}
        <Row>
          {t.state !== 'HUMAN' && <Btn label={L('Take over', 'मैं जवाब दूँगा')} disabled={busy} onPress={() => state('HUMAN')} />}
          {t.state !== 'AI' && <Btn label={L('Give back to the assistant', 'असिस्टेंट को वापस दें')} disabled={busy} onPress={() => state('AI')} />}
        </Row>
        {!!error && <Note text={error} tone="bad" />}
      </View>
      <ScrollView ref={list} style={base.grow} contentContainerStyle={s.list} onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}>
        {t.messages.map((m) => (
          <View key={m.id} style={[s.bubble, m.author !== 'CUSTOMER' && s.ours]}>
            <Txt kind="muted">{m.author === 'CUSTOMER' ? L('Customer', 'ग्राहक') : m.author === 'HUMAN' ? L('Your team', 'आपकी टीम') : t.assistantName} · {whenLabel(m.at)}</Txt>
            {!!m.text && <Txt>{m.text}</Txt>}
            {m.hasImage && <Txt kind="muted">{L('Photo: open it on the website', 'फ़ोटो: वेबसाइट पर देखें')}</Txt>}
            {m.cards.map((c, i) => <Txt key={i} kind="muted">{[c.title, c.subtitle, ...(c.lines ?? [])].filter(Boolean).join(' · ')}</Txt>)}
            {m.status === 'FAILED' && <Note text={L('Not delivered', 'नहीं पहुँचा')} tone="bad" />}
          </View>
        ))}
      </ScrollView>
      <View style={s.bar}>
        {closed ? <Note text={L("WhatsApp allows a reply only within 24 hours of the customer's last message.", 'WhatsApp पर ग्राहक के आखिरी संदेश के 24 घंटे के अंदर ही जवाब दे सकते हैं।')} /> : <>
          <Input label={L('Your reply', 'आपका जवाब')} value={text} onChange={setText} multiline max={2000} />
          <Btn kind="primary" label={L('Send', 'भेजें')} disabled={busy || !text.trim()} onPress={() => void send()} />
        </>}
      </View>
    </Screen>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 0 },
  bar: { padding: space[4], gap: space[2], backgroundColor: surface.card },
  list: { padding: space[4], gap: space[2] },
  bubble: { alignSelf: 'flex-start', maxWidth: '88%', backgroundColor: surface.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, padding: space[4], gap: space[2] },
  ours: { alignSelf: 'flex-end', borderColor: color.accent },
});
