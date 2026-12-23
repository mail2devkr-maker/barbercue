import { useEffect, useState } from 'react';
import { AppState, Linking, Share, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { HOME_INCIDENT_KINDS, HOME_TICKET_CATEGORIES, type HomeBookingStatus } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { homeApi, money, useBag, useLang, useLoad, type HomeBookingDto } from '../../lib/home';
import { whatsappLink, whatsappNumber } from '../../lib/whatsapp';
import { AskReason, base, Box, Btn, Chip, confirmAction, DateTimeField, Input, istPlus, istToday, istToIso, Note, Row, Select, Split, Txt } from '../../components/owner/kit';
import { ChatWithSalonButton } from '../../components/connect/ChatWithSalonButton';
import { Page } from '../../components/jobs/JobUi';
import { QrMatrixView } from '../../components/owner/QrMatrixView';
import { Checked, KindBadge, Loading, Person, PriceLines, useAct, words } from '../../components/home-services/HomeUi';

const LIVE = ['REQUESTED', 'AWAITING_ASSIGNMENT', 'INVITED', 'CONFIRMED', 'PREPARING', 'ON_THE_WAY', 'ARRIVED', 'CHECKED_IN', 'IN_PROGRESS', 'ADDRESS_ISSUE'];
const CODE = ['CONFIRMED', 'PREPARING', 'ON_THE_WAY', 'ARRIVED', 'ADDRESS_ISSUE'];
const KEPT = ['DELAY', 'EXTRA_APPROVED', 'PAYMENT_RECORDED', 'RESCHEDULED', 'PROVIDER_CHANGED'];
const MARKS: [string, string][] = [['overall', 'Overall'], ['quality', 'Service quality'], ['behaviour', 'Behaviour'], ['punctuality', 'Punctuality'], ['hygiene', 'Hygiene'], ['transparency', 'Price transparency']];
const capital = (v: string) => { const w = words(v); return w.charAt(0).toUpperCase() + w.slice(1); };
const choices = (keys: readonly string[], tr: (s: string) => string) => keys.map((k) => ({ id: k, label: tr(capital(k)) }));
const go = (url: string) => void Linking.openURL(url).catch(() => undefined);
interface Loc { mode: string; reason: string | null; location: { lat: number; lng: number } | null; lastUpdatedAt: string | null }
type Panel = 'time' | 'help' | 'safety' | 'review' | null;

export default function HomeTrackingScreen({ navigation, route }: NativeStackScreenProps<AccountStackParamList, 'HomeTracking'>) {
  const { code } = route.params;
  const { t, status: label, when, tr, note, etaText, time } = useLang();
  const [, setBag] = useBag();
  const root = `home/me/bookings/${code}`;
  const { data: b, error, reload } = useLoad<HomeBookingDto>(root);
  const { data: loc, reload: reloadLoc } = useLoad<Loc>(b?.can.track ? `${root}/tracking` : null);
  const { act, busy, banner } = useAct(reload);
  const [secret, setSecret] = useState<{ code: string; qr: string; expiresAt: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [at, setAt] = useState(`${istPlus(1)}T11:00`);
  const [help, setHelp] = useState({ category: HOME_TICKET_CATEGORIES[0] as string, message: '' });
  const [incident, setIncident] = useState({ kind: HOME_INCIDENT_KINDS[0] as string, description: '' });
  const [marks, setMarks] = useState<Record<string, number>>({ overall: 5, quality: 5, behaviour: 5, punctuality: 5, hygiene: 5, transparency: 5 });
  const [comment, setComment] = useState('');
  const focused = useIsFocused();
  const live = !!b && LIVE.includes(b.status);
  useEffect(() => {
    if (!live || !focused) return;
    const id = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      reload();
      reloadLoc();
    }, 15_000);
    return () => clearInterval(id);
  }, [live, focused, reload, reloadLoc]);
  if (!b) return <Page><Loading error={error} retry={reload} /></Page>;
  const send = (path: string, body: unknown = {}, ok?: string) => act(() => homeApi(`${root}/${path}`, 'POST', body), ok);
  const sendPanel = (path: string, body: unknown, ok: string) => void send(path, body, ok).then((done) => { if (done) setPanel(null); });
  const toggle = (p: Panel) => () => setPanel(panel === p ? null : p);
  const pro = b.professional;
  const ad = b.address;
  const lastAsk = b.history.filter((h) => h.to === 'RESCHEDULE_REQUESTED').at(-1);
  return (
    <Page>
      {error && <Note tone="bad" text={tr(error)} />}
      <Box>
        <Txt kind="h1">{label(b.status)}</Txt>
        <Txt kind="muted">{b.code} · {when(b.serviceStart)}</Txt>
        <Row><Chip tone="hot" text={tr('Home service')} /><KindBadge kind={b.provider.kind} label={b.provider.label} /></Row>
        {b.eta && live && (
          <>
            <Txt kind="strong">{t('eta')}: {b.mode === 'INSTANT' || b.status === 'ON_THE_WAY' ? etaText(b.eta.from, b.eta.to) : `${time(b.eta.from)} – ${time(b.eta.to)}`}</Txt>
            <Txt kind="muted">{tr(`${b.eta.approximate ? `${t('approx')} · ` : ''}Updated ${time(b.eta.updatedAt)}${b.delayMinutes ? ` · running about ${b.delayMinutes} min late` : ''}`)}</Txt>
          </>
        )}
        {pro && (
          <>
            <Person name={pro.name} url={pro.photoUrl}><Row><Checked badges={pro.badges} /></Row></Person>
            {!!pro.phone && (
              <Row>
                <Btn label={tr('📞 Call')} onPress={() => go(`tel:${pro.phone}`)} />
                {!!whatsappNumber(pro.phone) && <Btn label={tr('WhatsApp')} onPress={() => go(whatsappLink(`Hello ${pro.name}, about my FastQue home service booking ${b.code}: `, pro.phone))} />}
              </Row>
            )}
          </>
        )}
        <ChatWithSalonButton target={{ homeBookingCode: b.code }} label={tr('Chat with your professional')} />
        {b.status === 'ARRIVED' && <Note text={tr(`Check that the person is ${pro?.name ?? 'your professional'} before sharing your code. If it is someone else, do not start the service; report it below.`)} />}
      </Box>
      {banner}
      {CODE.includes(b.status) && (
        <Box>
          <Btn kind="primary" label={t('startCode')} disabled={busy} onPress={() => void act(async () => setSecret(await homeApi(`${root}/start-code`, 'POST', {})), '')} />
          <Txt kind="muted">{t('startCodeHint')}</Txt>
          {secret && <><Txt kind="big">{secret.code}</Txt><QrMatrixView value={secret.qr} label={t('startCode')} size={160} /><Txt kind="muted">{tr(`Expires ${time(secret.expiresAt)}`)}</Txt></>}
        </Box>
      )}
      {b.can.track && loc && (
        <Box>
          <Txt kind="h2">{tr('Location')}</Txt>
          {loc.location ? (
            <>
              <Txt>{tr(loc.mode === 'RECENT' ? 'Recently shared location' : loc.reason)}{tr(loc.lastUpdatedAt ? ` · last updated ${time(loc.lastUpdatedAt)}` : '')}</Txt>
              <Btn label={tr('Open on a map')} onPress={() => go(`https://www.openstreetmap.org/?mlat=${loc.location!.lat}&mlon=${loc.location!.lng}#map=15/${loc.location!.lat}/${loc.location!.lng}`)} />
            </>
          ) : <Txt>{tr(loc.reason)}</Txt>}
        </Box>
      )}
      {b.adjustments.filter((x) => x.status === 'PENDING').map((x) => (
        <Box key={x.id}>
          <Txt kind="h2">{tr('Approve an extra?')}</Txt>
          <Txt>{x.description} · {money(x.amountPaise)}{tr(x.minutes ? ` · ${x.minutes} more minutes` : '')}</Txt>
          <Row><Btn kind="primary" label={tr('Approve')} disabled={busy} onPress={() => void send(`extras/${x.id}`, { approve: true }, 'Added')} /><Btn label={tr('No')} disabled={busy} onPress={() => void send(`extras/${x.id}`, { approve: false }, 'Declined')} /></Row>
        </Box>
      ))}
      {b.status === 'REPLACEMENT_REQUESTED' && (
        <Box>
          <Txt kind="h2">{tr('Your professional cannot come')}</Txt>
          {!!b.replacementProposedId && <><Btn kind="primary" label={tr('Accept the proposed replacement')} disabled={busy} onPress={() => void send('replacement', { choice: 'APPROVE' })} /><Btn label={tr('See their profile')} onPress={() => navigation.navigate('HomeProfessional', { id: b.replacementProposedId! })} /></>}
          <Btn label={tr('Ask anyone eligible')} disabled={busy} onPress={() => void send('replacement', { choice: 'ANY' })} />
        </Box>
      )}
      {b.status === 'RESCHEDULE_REQUESTED' && !!b.rescheduleTo && (
        <Box>
          <Txt>{tr(`New time requested: ${when(b.rescheduleTo)}`)}</Txt>
          {lastAsk?.by !== 'CUSTOMER'
            ? <Row><Btn kind="primary" label={tr('Accept')} disabled={busy} onPress={() => void send('reschedule/answer', { approve: true })} /><Btn label={tr('Keep original')} disabled={busy} onPress={() => void send('reschedule/answer', { approve: false })} /></Row>
            : <Txt kind="muted">{tr('Waiting for the professional to answer.')}</Txt>}
        </Box>
      )}
      <Box>
        {b.items.map((i) => <Split key={i.id}><View style={base.grow}><Txt>{tr(i.name)}{i.quantity > 1 ? ` × ${i.quantity}` : ''}</Txt></View><Txt kind="muted">{tr(`${i.durationMinutes} min`)}</Txt></Split>)}
        <PriceLines lines={b.price.lines} totalPaise={b.totalPaise} />
        <Txt kind="muted">{tr(`Pay ${b.collectedBy} directly (${words(b.paymentMethod)}). Bill issued by ${b.invoiceIssuedBy}. FastQue does not process this payment.`)}</Txt>
        {!!b.upiVpa && <Txt kind="strong">{tr(`UPI ID: ${b.upiVpa}`)}</Txt>}
        {b.payments.filter((p) => !p.voided).map((p) => (
          <View key={p.id} style={base.gap}>
            <Txt>{tr(`${money(p.amountPaise)} recorded (${words(p.method)})${p.customerConfirmedAt ? ' · confirmed by you' : p.disputedAt ? ' · disputed' : ''}`)}</Txt>
            {!p.customerConfirmedAt && !p.disputedAt && (
              <>
                <Btn kind="primary" label={tr('I paid this')} disabled={busy} onPress={() => void send(`payments/${p.id}`, { agree: true }, 'Thank you')} />
                <AskReason label={tr('Dispute')} reasonLabel={tr('What is wrong with this payment record?')} min={3} disabled={busy} onSubmit={(note) => void send(`payments/${p.id}`, { agree: false, note }, 'Sent to support')} />
              </>
            )}
          </View>
        ))}
        {b.duePaise > 0 && <Txt kind="strong">{tr(`Due: ${money(b.duePaise)}`)}</Txt>}
      </Box>
      <Box>
        <Txt kind="strong">{t('address')}</Txt>
        <Txt>{[ad.full?.house, ad.full?.building, ad.full?.street, ad.locality, ad.full?.landmark, ad.city, ad.postalCode].filter(Boolean).join(', ')}</Txt>
      </Box>
      <Box>
        <Row>
          {b.can.reschedule && <Btn label={t('reschedule')} onPress={toggle('time')} />}
          {b.can.rebook && (
            <Btn kind="primary" label={t('rebook')} disabled={busy} onPress={() => void act(async () => {
              const r = await homeApi<{ professionalId: string | null; providerId: string; items: { offeringId: string; quantity: number }[] }>(`${root}/rebook`);
              setBag(r.items.map((i, n) => ({ offeringId: i.offeringId, serviceCode: '', name: b.items[n]?.name ?? 'Service', quantity: i.quantity, professionalId: r.professionalId ?? undefined, providerId: r.providerId, providerName: pro?.name ?? b.provider.name })));
              navigation.navigate('HomeBooking');
            }, '')} />
          )}
          {b.can.review && <Btn kind="primary" label={tr('Review')} onPress={toggle('review')} />}
          <Btn label={t('support')} onPress={toggle('help')} />
          <Btn kind="danger" label={t('safety')} onPress={toggle('safety')} />
          {live && <Btn label={tr('Share status')} disabled={busy} onPress={() => void act(async () => { const r = await homeApi<{ token: string }>(`${root}/share`, 'POST', {}); await Share.share({ message: `https://fastque.com/home-services/shared/${r.token}` }); }, 'The shared link shows no address or phone number.')} />}
        </Row>
        {b.can.cancel && <AskReason label={t('cancel')} reasonLabel={tr('Why are you cancelling? There is no charge.')} min={3} disabled={busy} onSubmit={(reason) => void send('cancel', { reason }, 'Cancelled')} />}
        {['CONFIRMED', 'PREPARING', 'ON_THE_WAY'].includes(b.status) && <AskReason plain label={tr('Professional did not arrive')} reasonLabel={tr('What happened?')} min={3} disabled={busy} onSubmit={(reason) => void send('no-show', { reason })} />}
        {pro && <Btn label={tr('Block')} a11y={tr(`Block: ${pro.name}`)} disabled={busy} onPress={() => confirmAction(tr('Stop being matched with this professional?'), () => void send('block', {}, 'Blocked. You will not be matched again.'), tr('Block'), tr('Back'))} />}
      </Box>
      {panel === 'time' && (
        <Box>
          <DateTimeField label={tr(`${t('reschedule')} (IST)`)} value={at} min={istToday()} onChange={setAt} />
          <Btn kind="primary" label={t('submit')} disabled={busy || !at} onPress={() => sendPanel('reschedule', { startAt: istToIso(at) }, 'Sent')} />
        </Box>
      )}
      {panel === 'help' && (
        <Box>
          <Select label={tr('What is it about?')} value={help.category} options={choices(HOME_TICKET_CATEGORIES, tr)} onChange={(category) => setHelp({ ...help, category })} />
          <Input label={tr('Tell us more')} value={help.message} multiline max={2000} onChange={(message) => setHelp({ ...help, message })} />
          <Btn kind="primary" label={t('submit')} disabled={busy || help.message.trim().length < 5} onPress={() => sendPanel('tickets', help, 'Support request sent')} />
        </Box>
      )}
      {panel === 'safety' && (
        <Box>
          <Note text={t('emergency')} />
          <Btn kind="danger" label={tr('Call 112')} onPress={() => go('tel:112')} />
          <Select label={tr('What happened?')} value={incident.kind} options={choices(HOME_INCIDENT_KINDS, tr)} onChange={(kind) => setIncident({ ...incident, kind })} />
          <Input label={tr('Details')} value={incident.description} multiline max={2000} onChange={(description) => setIncident({ ...incident, description })} />
          <Btn kind="danger" label={t('submit')} disabled={busy || incident.description.trim().length < 5} onPress={() => sendPanel('incident', incident, 'Reported to FastQue staff. In danger, call 112.')} />
          {['ARRIVED', 'CHECKED_IN', 'IN_PROGRESS'].includes(b.status) && <AskReason plain label={tr('Stop the service')} reasonLabel={tr('Why are you stopping the service?')} min={3} disabled={busy} onSubmit={(reason) => void send('interrupt', { reason })} />}
        </Box>
      )}
      {panel === 'review' && (
        <Box>
          {MARKS.map(([k, l]) => <Select key={k} label={tr(l)} value={String(marks[k])} options={['5', '4', '3', '2', '1'].map((x) => ({ id: x, label: `★ ${x}` }))} onChange={(v) => setMarks({ ...marks, [k]: Number(v) })} />)}
          <Input label={tr('Comment (optional)')} value={comment} multiline max={1000} onChange={setComment} />
          <Btn kind="primary" label={t('submit')} disabled={busy} onPress={() => sendPanel('review', { ...marks, ...(comment.trim() ? { comment: comment.trim() } : {}) }, 'Thank you')} />
        </Box>
      )}
      {b.tickets.length > 0 && <Box><Txt kind="strong">{tr('Support')}</Txt>{b.tickets.map((x) => <Txt key={x.id} kind="muted">#{x.number} {tr(words(x.category))} · {tr(words(x.status))}</Txt>)}</Box>}
      <Box>
        <Txt kind="h2">{tr('Timeline')}</Txt>
        {b.history.filter((h) => h.to || KEPT.includes(h.kind)).map((h, i) => <View key={i}><Txt kind="strong">{h.to ? label(h.to as HomeBookingStatus) : tr(capital(h.kind))}</Txt><Txt kind="muted">{when(h.at)}{h.note ? ` · ${note(h.note)}` : ''}</Txt></View>)}
      </Box>
    </Page>
  );
}
