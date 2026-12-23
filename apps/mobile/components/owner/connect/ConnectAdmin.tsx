import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { CONNECT_INTENT_LABEL, CONNECT_LOW_RISK_INTENTS, formatPaise } from '@barbercue/shared';
import { apiDownloadFile } from '../../../lib/api';
import { connectApi, connectErrorText } from '../../../lib/connect';
import { useThemeTokens } from '../../../lib/theme-mode';
import { base, Box, Btn, Check, confirmAction, Input, Loading, Note, Row, Select, Split, Tabs, Tiles, TopNote, Txt } from '../kit';

interface SettingsDto {
  aiMode: string; autoReplyIntents: string[]; translationEnabled: boolean; followUpsEnabled: boolean;
  faq: { q: string; a: string }[]; parkingInfo: string | null; directions: string | null; aftercare: string | null;
}
type Reply = { id: string; title: string; body: string };
type Member = { userId: string; name: string; connectRole: string | null };
const MODES: [string, string][] = [['OFF', 'Off'], ['SUGGEST', 'Suggest replies for my team to approve'], ['AUTO', 'Answer simple questions automatically']];
const ROLES = [{ id: '', label: 'No access' }, { id: 'MANAGER', label: 'Manager' }, { id: 'RECEPTIONIST', label: 'Receptionist' }, { id: 'STYLIST', label: 'Stylist' }];

export function ConnectSettings({ salonId }: { salonId: string }) {
  const path = `salons/${salonId}`;
  const [st, setSt] = useState<SettingsDto | null>(null);
  const [facts, setFacts] = useState({ parkingInfo: '', directions: '', aftercare: '' });
  const [staff, setStaff] = useState<Member[] | null>(null);
  const [saved, setSaved] = useState<Reply[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [faq, setFaq] = useState({ q: '', a: '' });
  const [reply, setReply] = useState({ title: '', body: '' });
  useEffect(() => {
    let alive = true;
    connectApi<SettingsDto>(`${path}/settings`).then((r) => {
      if (!alive) return;
      setSt(r);
      setFacts({ parkingInfo: r.parkingInfo ?? '', directions: r.directions ?? '', aftercare: r.aftercare ?? '' });
    }).catch((e: unknown) => { if (alive) setMsg({ text: connectErrorText(e), bad: true }); });
    void connectApi<Member[]>(`${path}/staff`).then((r) => { if (alive) setStaff(r); }).catch(() => undefined);
    void connectApi<Reply[]>(`${path}/saved-replies`).then((r) => { if (alive) setSaved(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, [path]);
  const act = async (fn: () => Promise<unknown>) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ text: 'Saved', bad: false });
    } catch (e) {
      setMsg({ text: connectErrorText(e), bad: true });
    }
  };
  const save = (patch: Partial<SettingsDto>) => act(async () => setSt(await connectApi<SettingsDto>(`${path}/settings`, 'PUT', patch)));
  if (!st) return msg ? <Note text={msg.text} tone="bad" /> : <Loading />;
  const note = msg && <TopNote text={msg.text} tone={msg.bad ? 'bad' : 'good'} />;
  return (
    <View style={base.gap}>
      {note}
      <Box>
        <Txt kind="h2">Connect AI</Txt>
        <Txt kind="muted">AI only uses your services, prices, hours, offers, policies and the answers below. It never invents prices or availability, and every automatic reply is labelled as AI.</Txt>
        {MODES.map(([v, label]) => <Check key={v} radio label={label} checked={st.aiMode === v} onChange={() => void save({ aiMode: v })} />)}
        {st.aiMode === 'AUTO' && (
          <>
            <Txt kind="strong">Questions AI may answer by itself</Txt>
            {CONNECT_LOW_RISK_INTENTS.map((i) => <Check key={i} label={CONNECT_INTENT_LABEL[i]} checked={st.autoReplyIntents.includes(i)} onChange={(on) => void save({ autoReplyIntents: on ? [...st.autoReplyIntents, i] : st.autoReplyIntents.filter((x) => x !== i) })} />)}
            <Txt kind="muted">Complaints, refunds, payments, custom prices and safety are always handed to a person.</Txt>
          </>
        )}
        <Check label="Offer translation (needs an AI provider)" checked={st.translationEnabled} onChange={(translationEnabled) => void save({ translationEnabled })} />
        <Check label="Thank-you, feedback and aftercare messages after a visit" checked={st.followUpsEnabled} onChange={(followUpsEnabled) => void save({ followUpsEnabled })} />
      </Box>
      <Box>
        <Txt kind="h2">Facts customers ask about</Txt>
        <Input label="Parking" value={facts.parkingInfo} max={500} onChange={(parkingInfo) => setFacts({ ...facts, parkingInfo })} />
        <Input label="Directions" value={facts.directions} max={500} onChange={(directions) => setFacts({ ...facts, directions })} />
        <Input label="Aftercare" value={facts.aftercare} max={800} onChange={(aftercare) => setFacts({ ...facts, aftercare })} />
        <Row><Btn label="Save facts" kind="primary" onPress={() => void save({ parkingInfo: facts.parkingInfo.trim() || null, directions: facts.directions.trim() || null, aftercare: facts.aftercare.trim() || null })} /></Row>
        <Txt kind="strong">FAQ</Txt>
        {st.faq.map((f, i) => <Split key={`${f.q}${i}`}><View style={base.grow}><Txt kind="strong">{f.q}</Txt><Txt kind="muted">{f.a}</Txt></View><Btn label="Remove" a11y={`Remove question ${f.q}`} onPress={() => void save({ faq: st.faq.filter((_, k) => k !== i) })} /></Split>)}
        <Input label="Question" value={faq.q} max={200} onChange={(q) => setFaq({ ...faq, q })} />
        <Input label="Answer" value={faq.a} max={800} onChange={(a) => setFaq({ ...faq, a })} />
        <Row><Btn label="Add FAQ" disabled={!faq.q.trim() || !faq.a.trim()} onPress={() => void save({ faq: [...st.faq, { q: faq.q.trim(), a: faq.a.trim() }] }).then(() => setFaq({ q: '', a: '' }))} /></Row>
      </Box>
      <Box>
        <Txt kind="h2">Saved replies</Txt>
        {saved.map((r) => <Split key={r.id}><View style={base.grow}><Txt kind="strong">{r.title}</Txt><Txt kind="muted">{r.body}</Txt></View><Btn label="Remove" a11y={`Remove saved reply ${r.title}`} onPress={() => void act(async () => setSaved(await connectApi<Reply[]>(`${path}/saved-replies/${r.id}`, 'DELETE')))} /></Split>)}
        <Input label="Title" value={reply.title} max={80} onChange={(title) => setReply({ ...reply, title })} />
        <Input label="Reply text" value={reply.body} max={1000} multiline onChange={(body) => setReply({ ...reply, body })} />
        <Row><Btn label="Save reply" kind="primary" disabled={!reply.title.trim() || !reply.body.trim()} onPress={() => void act(async () => { setSaved(await connectApi<Reply[]>(`${path}/saved-replies`, 'POST', { title: reply.title.trim(), body: reply.body.trim() })); setReply({ title: '', body: '' }); })} /></Row>
      </Box>
      {staff && (
        <Box>
          <Txt kind="h2">Who can answer chats</Txt>
          <Txt kind="muted">Managers see and assign everything. Receptionists answer chats. Stylists only see chats assigned to them.</Txt>
          {!staff.length && <Txt kind="muted">No staff yet.</Txt>}
          {staff.map((m) => (
            <Select key={m.userId} label={m.name} value={m.connectRole ?? ''} options={ROLES} onChange={(role) => {
              const label = ROLES.find((r) => r.id === role)?.label ?? '';
              confirmAction(role ? `Give ${m.name} the ${label} role in Connect chats?` : `Remove ${m.name} from Connect chats?`, () => void act(async () => setStaff(await connectApi<Member[]>(`${path}/staff`, 'PUT', { userId: m.userId, role: role || null }))));
            }} />
          ))}
        </Box>
      )}
      {note}
    </View>
  );
}

const secs = (x: number | null) => (x == null ? 'No data yet' : x < 90 ? `${x}s` : x < 5400 ? `${Math.round(x / 60)} min` : `${Math.round(x / 3600)} h`);
const pct = (x: number | null) => (x == null ? 'No data yet' : `${x}%`);
interface AnalyticsDto {
  totals: { conversations: number; active: number; awaitingSalon: number; unansweredMessages: number };
  responsiveness: { firstResponseAvgSeconds: number | null; firstResponseMedianSeconds: number | null; resolutionAvgSeconds: number | null };
  ai: { autoReplyRatePct: number | null; escalationRatePct: number | null };
  bookings: { modificationRequests: number; cancellationPreventionRatePct: number | null; rebookingsFromChat: number };
  revenue: { quotationAcceptanceRatePct: number | null; additionalServicePaise: number; acceptedQuotationPaise: number };
  satisfaction: { averageRating: number | null };
  peakHours: { hour: number; messages: number }[];
  topQuestions: { label: string; count: number }[];
  staff: { userId: string; name: string; replies: number; firstResponseMedianSeconds: number | null }[];
  definitions: Record<string, string>;
}

export function ConnectAnalytics({ salonId }: { salonId: string }) {
  const { color } = useThemeTokens();
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('week');
  const [a, setA] = useState<AnalyticsDto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    connectApi<AnalyticsDto>(`salons/${salonId}/analytics?period=${period}`)
      .then((r) => { if (alive) { setA(r); setErr(null); } })
      .catch((e: unknown) => { if (alive) setErr(connectErrorText(e)); });
    return () => { alive = false; };
  }, [salonId, period]);
  const exportCsv = async () => {
    setBusy(true);
    setErr(null);
    try {
      const uri = await apiDownloadFile(`connect/salons/${salonId}/analytics.csv?period=${period}`, 'fastque-connect-analytics.csv');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: 'FastQue Connect analytics', UTI: 'public.comma-separated-values-text' });
      else setErr('Sharing is not available on this device.');
    } catch (e) {
      setErr(connectErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const top = Math.max(1, ...(a?.peakHours ?? []).map((h) => h.messages));
  return (
    <View style={base.gap}>
      <Tabs label="Period" value={period} onChange={setPeriod} tabs={[{ id: 'day', label: 'Today' }, { id: 'week', label: '7 days' }, { id: 'month', label: '30 days' }]} />
      {err && <Note text={err} tone="bad" />}
      {!a ? !err && <Loading /> : (
        <>
          <Tiles items={[
            ['Conversations', a.totals.conversations], ['Active', a.totals.active], ['Awaiting your reply', a.totals.awaitingSalon], ['Unanswered messages', a.totals.unansweredMessages],
            ['First reply (avg)', secs(a.responsiveness.firstResponseAvgSeconds)], ['First reply (median)', secs(a.responsiveness.firstResponseMedianSeconds)], ['Resolution (avg)', secs(a.responsiveness.resolutionAvgSeconds)],
            ['AI auto-reply rate', pct(a.ai.autoReplyRatePct)], ['Hand-off to a person', pct(a.ai.escalationRatePct)], ['Booking change requests', a.bookings.modificationRequests],
            ['Cancellations prevented', pct(a.bookings.cancellationPreventionRatePct)], ['Rebookings from chat', a.bookings.rebookingsFromChat],
            ['Quotation acceptance', pct(a.revenue.quotationAcceptanceRatePct)], ['Extra service revenue', formatPaise(a.revenue.additionalServicePaise + a.revenue.acceptedQuotationPaise)],
            ['Average rating', a.satisfaction.averageRating ?? 'No data yet'],
          ]} />
          <Box>
            <Txt kind="strong">Busiest hours (customer messages)</Txt>
            {a.peakHours.length ? [...a.peakHours].sort((x, y) => x.hour - y.hour).map((h) => (
              <View key={h.hour} style={s.hour}><View style={s.hourLabel}><Txt kind="muted">{h.hour % 12 || 12} {h.hour >= 12 ? 'PM' : 'AM'}</Txt></View><View style={base.grow}><View style={[s.bar, { width: `${(h.messages / top) * 100}%`, backgroundColor: color.accent }]} /></View><Txt kind="muted">{h.messages}</Txt></View>
            )) : <Txt kind="muted">No data yet</Txt>}
          </Box>
          <Box><Txt kind="strong">Top questions</Txt>{a.topQuestions.length ? a.topQuestions.map((q) => <Split key={q.label}><View style={base.grow}><Txt>{q.label}</Txt></View><Txt kind="strong">{q.count}</Txt></Split>) : <Txt kind="muted">No data yet</Txt>}</Box>
          <Box><Txt kind="strong">Team replies</Txt>{a.staff.length ? a.staff.map((x) => <Split key={x.userId}><View style={base.grow}><Txt>{x.name}</Txt></View><Txt kind="muted">{x.replies} replies · {secs(x.firstResponseMedianSeconds)}</Txt></Split>) : <Txt kind="muted">No data yet</Txt>}</Box>
          <Box><Txt kind="strong">How these are counted</Txt>{Object.entries(a.definitions).map(([k, v]) => <Txt key={k} kind="muted">{v}</Txt>)}<Txt kind="muted">Sentiment is an advisory signal from simple rules, not a verified fact.</Txt></Box>
          <Row><Btn label={busy ? 'Preparing…' : 'Export CSV'} disabled={busy} onPress={() => void exportCsv()} /></Row>
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  hour: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hourLabel: { width: 52 },
  bar: { height: 12, borderRadius: 6, minWidth: 4 },
});
