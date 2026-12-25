import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, readsHindi, winBackWhatsAppText, type WinBackDto, type WinBackPersonDto, type WinBackSendResultDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { hiText } from '../../lib/hi-text';
import { useLanguage } from '../../lib/language-context';
import type { ShopLink } from '../../lib/shop-link';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { whatsappLink, whatsappNumber } from '../../lib/whatsapp';
import { ActionPill, Button, Card, InlineError } from '../ui';

const SHORT = 5;
const DAY = 86_400_000;
const daysAgo = (iso: string) => Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));

const EN = {
  title: 'Call old customers back',
  about: (n: number) => `${n === 1 ? '1 customer has' : `${n} customers have`} not come for a month or more. The app asks each person at most once in 30 days.`,
  send: (n: number) => (n === 1 ? 'Send 1 app message' : `Send ${n} app messages`),
  sent: (n: number) => (n === 0 ? 'Everyone was already asked.' : n === 1 ? 'Message sent to 1 customer.' : `Message sent to ${n} customers.`),
  closed: 'You can invite customers here once your shop page is open to the public.',
  last: (n: number) => `Last visit ${n} days ago`,
  asked: 'Asked this month',
  customer: 'Customer',
  all: (n: number) => `Show all (${n})`,
  less: 'Show less',
  failed: 'Could not send the message. Please try again.',
};
const HI: typeof EN = {
  title: 'पुराने ग्राहकों को वापस बुलाएँ',
  about: (n) => `${n} ग्राहक एक महीने या उससे ज़्यादा समय से नहीं आए। ऐप हर ग्राहक से 30 दिन में एक ही बार पूछता है।`,
  send: (n) => `ऐप में ${n} ग्राहकों को संदेश भेजें`,
  sent: (n) => (n === 0 ? 'सबको पहले ही संदेश जा चुका है।' : `${n} ग्राहकों को संदेश भेज दिया।`),
  closed: 'दुकान का पेज ग्राहकों के लिए खुलते ही आप यहाँ से उन्हें बुला सकेंगे।',
  last: (n) => `पिछली विज़िट ${n} दिन पहले`,
  asked: 'इस महीने पूछ लिया',
  customer: 'ग्राहक',
  all: (n) => `सब दिखाएँ (${n})`,
  less: 'कम दिखाएँ',
  failed: 'संदेश नहीं गया। फिर कोशिश करें।',
};

/**
 * The app's side of the website's WinBackPanel: customers whose last visit is a month or more ago. One press sends the
 * message in the app; WhatsApp opens ready to send on the shop's own phone. Shows nothing when there is nobody to ask.
 */
export function WinBackPanel({ salonId, shop }: { salonId: string; shop: ShopLink | null }) {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const l = readsHindi(language) ? hiText(HI) : EN;
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.winBack}`;
  const [data, setData] = useState<WinBackDto | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => apiFetch<WinBackDto>(base).then(setData).catch(() => setData(null)), [base]);
  useEffect(() => { void load(); }, [load]);

  const sendAll = async () => {
    setBusy(true);
    setError(null);
    try {
      setSent((await apiFetch<WinBackSendResultDto>(base, { method: 'POST' })).sent);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : l.failed);
    } finally {
      setBusy(false);
    }
  };

  const openWhatsApp = (person: WinBackPersonDto, link: ShopLink) => {
    void Linking.openURL(whatsappLink(winBackWhatsAppText(language, { customerName: person.name, shopName: link.name, url: link.url }), person.phone))
      .then(() => {
        const invitedAt = new Date().toISOString();
        setData((d) => d && {
          ...d,
          canNotify: d.canNotify - (person.inApp && !person.invitedAt ? 1 : 0),
          people: d.people.map((p) => (p.key === person.key ? { ...p, invitedAt } : p)),
        });
        return apiFetch(`${base}/${DASHBOARD_PATHS.invited}`, { method: 'POST', body: JSON.stringify({ key: person.key }) });
      })
      .catch(() => undefined);
  };

  if (!data || data.total === 0) return null;
  return (
    <Card style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">{l.title}</Text>
      <Text style={styles.muted}>{l.about(data.total)}</Text>
      {shop && data.canNotify > 0 && <Button title={l.send(data.canNotify)} onPress={() => void sendAll()} loading={busy} style={styles.main} />}
      {!shop && <Text style={styles.muted}>{l.closed}</Text>}
      {sent !== null && <Text style={styles.done} accessibilityLiveRegion="polite">{l.sent(sent)}</Text>}
      {!!error && <InlineError message={error} />}
      {(all ? data.people : data.people.slice(0, SHORT)).map((p) => (
        <View key={p.key} style={styles.person}>
          <View style={styles.who}>
            <Text style={styles.name}>{p.name ?? p.phone ?? l.customer}</Text>
            <Text style={styles.muted}>{[l.last(daysAgo(p.lastVisitAt)), p.lastService].filter(Boolean).join(' · ')}</Text>
            {p.invitedAt && <Text style={styles.done}>{l.asked}</Text>}
          </View>
          {shop && whatsappNumber(p.phone) && <ActionPill kind="whatsapp" title="WhatsApp" onPress={() => openWhatsApp(p, shop)} />}
        </View>
      ))}
      {data.people.length > SHORT && <Button title={all ? l.less : l.all(data.people.length)} variant="outline" onPress={() => setAll(!all)} style={styles.main} />}
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4] },
  title: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: color.ink },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.muted, marginTop: 2 },
  main: { marginTop: space[3] },
  done: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.success, marginTop: 2 },
  person: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.border },
  who: { flex: 1, minWidth: 0 },
  name: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: color.ink },
});
