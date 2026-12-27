import { useCallback, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CONCIERGE_FOLLOW_UP_KINDS, CONCIERGE_FOLLOW_UP_LABEL, CONCIERGE_PERSONALITIES, CONCIERGE_PERSONALITY_LABEL, type ConciergeInboxItemDto, type ConciergeSettingsPatch, formatPaise, readsHindi } from '@barbercue/shared';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';
import { cgApi, type ConciergeOverview } from '../../lib/concierge';
import { connectErrorText, whenLabel } from '../../lib/connect';
import { useSalon } from '../../lib/salon-context';
import { useLanguage } from '../../lib/language-context';
import { hiText } from '../../lib/hi-text';
import { radius, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { EmptyState, Screen } from '../../components/ui';
import { base, Box, Btn, Check, Chip, confirmAction, Loading, Note, NoteHost, Row, Select, Split, Tabs, Tiles, TopNote, Txt } from '../../components/owner/kit';

type Page = 'chats' | 'results' | 'settings' | 'whatsapp';
type Props = NativeStackScreenProps<OwnerShopStackParamList, 'OwnerConcierge'>;
interface Results {
  conversations: number; bookings: number; queueJoins: number; conversionPercent: number | null; bookedValuePaise: number; completedValuePaise: number; receivedPaise: number; waitingNow: number; rating: number | null;
  month: { replies: number; replyLimit: number; totalPaise: number; whatsappUnpriced: number };
}

/** The owner's AI Concierge: chats and takeover, results, on/off and the main choices, WhatsApp. */
export default function OwnerConciergeScreen({ navigation }: Props) {
  const { selectedSalonId } = useSalon();
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const L = (en: string, h: string) => (hi ? hiText(h) : en);
  const s = useThemedStyles(makeStyles);
  const [page, setPage] = useState<Page>('chats');
  const [o, setO] = useState<ConciergeOverview | null>(null);
  const [rows, setRows] = useState<ConciergeInboxItemDto[] | null>(null);
  const [n, setN] = useState<Results | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const root = `salons/${selectedSalonId}`;

  const load = useCallback(async () => {
    if (!selectedSalonId) return;
    try {
      const [a, b, c] = await Promise.all([
        cgApi<ConciergeOverview>(root),
        cgApi<{ items: ConciergeInboxItemDto[] }>(`${root}/inbox${waiting ? '?needsHuman=true' : ''}`),
        cgApi<Results>(`${root}/insights?days=30`),
      ]);
      setO(a); setRows(b.items); setN(c);
    } catch (e) {
      setNote({ text: connectErrorText(e), bad: true });
    }
  }, [selectedSalonId, root, waiting]);
  useFocusEffect(useCallback(() => {
    void load();
    const t = setInterval(() => void load(), 20000);
    return () => clearInterval(t);
  }, [load]));

  const act = async (work: () => Promise<unknown>, done: string) => {
    setNote(null);
    try { await work(); await load(); setNote({ text: done, bad: false }); } catch (e) { setNote({ text: connectErrorText(e), bad: true }); }
  };
  const save = (p: ConciergeSettingsPatch) => void act(() => cgApi(`${root}/settings`, 'PATCH', p), L('Saved.', 'सहेजा गया।'));
  const site = () => void Linking.openURL(`https://fastque.com/dashboard/salons/${selectedSalonId}/concierge`).catch(() => undefined);

  if (!selectedSalonId) return <Screen edges={['bottom']} contentStyle={base.page}><EmptyState title={L('Select a shop', 'दुकान चुनें')} /></Screen>;
  if (!o) return <Screen edges={['bottom']} contentStyle={base.page}>{note ? <Note text={note.text} tone="bad" /> : <Loading />}</Screen>;
  const v = o.settings;
  const live = o.whatsapp.accounts.filter((a) => a.status !== 'DISCONNECTED');

  return (
    <NoteHost>
      <Screen scroll edges={['bottom']} contentStyle={base.page} topKey={page}>
        <View style={base.gap}>
          <TopNote text={note?.text} tone={note?.bad ? 'bad' : 'good'} />
          <Split>
            <View style={base.grow}><Txt kind="muted">{!o.inRollout ? L('FastQue has not opened this for your salon yet.', 'FastQue ने इसे आपके सैलून के लिए अभी नहीं खोला है।') : v.enabled && !v.paused ? L('Answering customers now.', 'अभी ग्राहकों को जवाब दे रहा है।') : v.enabled ? L('Paused.', 'रुका हुआ है।') : L('Switched off.', 'बंद है।')}</Txt></View>
            {v.enabled && <Btn label={v.paused ? L('Resume', 'फिर शुरू करें') : L('Pause', 'रोकें')} onPress={() => save({ paused: !v.paused })} />}
            <Btn kind={v.enabled ? 'ghost' : 'primary'} disabled={!o.inRollout && !v.enabled} label={v.enabled ? L('Switch off', 'बंद करें') : L('Switch on', 'चालू करें')} onPress={() => save({ enabled: !v.enabled })} />
          </Split>
          <Tabs label="AI Concierge" value={page} onChange={(p) => { setNote(null); setPage(p); }} tabs={[
            { id: 'chats', label: L('Chats', 'चैट'), count: n?.waitingNow || undefined }, { id: 'results', label: L('Results', 'नतीजे') }, { id: 'settings', label: L('Settings', 'सेटिंग') }, { id: 'whatsapp', label: 'WhatsApp' },
          ]} />

          {page === 'chats' && <>
            <Check label={L('Only chats waiting for a person', 'सिर्फ़ वे चैट जिन्हें आपकी ज़रूरत है')} checked={waiting} onChange={setWaiting} />
            {!rows ? <Loading /> : !rows.length ? <EmptyState title={L('No chats here.', 'यहाँ कोई चैट नहीं है।')} /> : rows.map((r) => (
              <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={`${L('Open chat with', 'चैट खोलें')} ${r.who}`} style={s.item} onPress={() => navigation.navigate('OwnerConciergeChat', { conversationId: r.id, title: r.who })}>
                <Split><View style={base.grow}><Txt kind="strong" lines={1}>{r.who}</Txt></View>{r.needsHuman && <Chip text={L('Needs you', 'आपकी ज़रूरत')} tone="hot" />}</Split>
                <Txt lines={2}>{r.lastText || L('Photo', 'फ़ोटो')}</Txt>
                <Txt kind="muted">{r.channel === 'WHATSAPP' ? 'WhatsApp' : L('Website', 'वेबसाइट')} · {whenLabel(r.lastAt)}</Txt>
              </Pressable>
            ))}
          </>}

          {page === 'results' && (!n ? <Loading /> : <>
            <Txt kind="muted">{L('Last 30 days', 'पिछले 30 दिन')}</Txt>
            <Tiles items={[
              [L('Customers who wrote', 'जिन ग्राहकों ने लिखा'), n.conversations], [L('Bookings by the assistant', 'असिस्टेंट की बुकिंग'), n.bookings], [L('Live queue joins', 'लाइव कतार में जुड़े'), n.queueJoins],
              [L('Chats that ended in a visit', 'चैट से बनी विज़िट'), n.conversionPercent === null ? '–' : `${n.conversionPercent}%`], [L('Booked value', 'बुकिंग की कीमत'), formatPaise(n.bookedValuePaise)], [L('Completed value', 'पूरी हुई विज़िट की कीमत'), formatPaise(n.completedValuePaise)],
              [L('Money recorded', 'दर्ज हुए पैसे'), formatPaise(n.receivedPaise)], [L('Rating', 'रेटिंग'), n.rating ?? '–'],
              [L('Answers this month', 'इस महीने के जवाब'), `${n.month.replies} / ${n.month.replyLimit}`], [L('Cost this month', 'इस महीने का खर्च'), formatPaise(Math.round(n.month.totalPaise))],
            ]} />
            {n.month.whatsappUnpriced > 0 && <Note text={L(`${n.month.whatsappUnpriced} WhatsApp messages have no price yet, so the cost is not complete.`, `${n.month.whatsappUnpriced} WhatsApp संदेशों की कीमत अभी पता नहीं है, इसलिए खर्च पूरा नहीं है।`)} />}
          </>)}

          {page === 'settings' && <>
            <Box>
              <Select label={L('Style of speaking', 'बोलने का तरीका')} value={v.personality} options={CONCIERGE_PERSONALITIES.map((id) => ({ id, label: CONCIERGE_PERSONALITY_LABEL[id] }))} onChange={(x) => save({ personality: x as typeof v.personality })} />
              <Select label={L('Language', 'भाषा')} value={v.language} options={[{ id: 'AUTO', label: L('Same as the customer', 'ग्राहक जैसी') }, { id: 'en', label: 'English' }, { id: 'hi', label: 'हिंदी' }, { id: 'hinglish', label: 'Hinglish' }]} onChange={(x) => save({ language: x as typeof v.language })} />
              <Check label={L('Show the chat on my FastQue page', 'मेरे FastQue पेज पर चैट दिखाएँ')} checked={v.websiteEnabled} onChange={(x) => save({ websiteEnabled: x })} />
              <Check label={L('Notify me when a customer needs a person', 'ग्राहक को इंसान चाहिए तो मुझे बताएँ')} checked={v.notifyEscalations} onChange={(x) => save({ notifyEscalations: x })} />
            </Box>
            <Box>
              <Txt kind="strong">{L('Messages it may start on WhatsApp', 'WhatsApp पर खुद भेजे जाने वाले संदेश')}</Txt>
              {!o.flags.CONCIERGE_PROACTIVE_ENABLED && <Note text={L('FastQue has not switched on these messages yet.', 'FastQue ने ये संदेश अभी चालू नहीं किए हैं।')} />}
              {CONCIERGE_FOLLOW_UP_KINDS.map((k) => <Check key={k} label={CONCIERGE_FOLLOW_UP_LABEL[k]} checked={v.followUps[k]} onChange={(x) => save({ followUps: { [k]: x } })} />)}
            </Box>
            <Btn label={L('Answers, styles and limits (website)', 'जवाब, स्टाइल और सीमाएँ (वेबसाइट)')} onPress={site} />
          </>}

          {page === 'whatsapp' && <>
            {live.map((a) => (
              <Box key={a.id}>
                <Split><Txt kind="strong">{a.displayPhone}</Txt><Chip text={a.status === 'CONNECTED' ? L('Connected', 'जुड़ा है') : L('Needs attention', 'ध्यान दें')} tone={a.status === 'CONNECTED' ? 'plain' : 'hot'} /></Split>
                {!!a.verifiedName && <Txt kind="muted">{a.verifiedName}</Txt>}
                {!!a.lastError && <Note text={a.lastError} tone="bad" />}
                <Row>
                  <Btn label={L('Check now', 'अभी जाँचें')} onPress={() => void act(() => cgApi(`${root}/whatsapp/${a.id}/check`, 'POST'), L('Checked.', 'जाँच हो गई।'))} />
                  <Btn label={L('Disconnect', 'हटाएँ')} onPress={() => confirmAction(L('Disconnect this number? The assistant stops answering on it.', 'यह नंबर हटाएँ? असिस्टेंट इस पर जवाब देना बंद कर देगा।'), () => void act(() => cgApi(`${root}/whatsapp/${a.id}`, 'DELETE'), L('Disconnected.', 'हटा दिया गया।')))} />
                </Row>
              </Box>
            ))}
            {!o.whatsapp.setup.ready ? <Note text={L('FastQue has not switched on WhatsApp yet.', 'FastQue ने WhatsApp अभी चालू नहीं किया है।')} /> : <>
              <Txt kind="muted">{L("Meta's sign-in opens in your browser. Sign in to FastQue there and choose WhatsApp.", 'Meta का साइन इन आपके ब्राउज़र में खुलेगा। वहाँ FastQue में साइन इन करके WhatsApp चुनें।')}</Txt>
              <Btn kind="primary" label={L('Connect WhatsApp', 'WhatsApp जोड़ें')} onPress={site} />
            </>}
          </>}
        </View>
      </Screen>
    </NoteHost>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  item: { backgroundColor: surface.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, padding: space[4], gap: space[2] },
});
