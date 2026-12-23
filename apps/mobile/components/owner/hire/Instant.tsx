import { useState } from 'react';
import { View } from 'react-native';
import {
  TALENT_BOOKING_CANCELLABLE, TALENT_BOOKING_DISPUTABLE, TALENT_DISPUTE_REASONS, TALENT_PAYMENT_METHODS, TALENT_SHIFT_KINDS,
  type TalentBookingDto, type TalentBookingStatus, type TalentCopyKey, type TalentEmployerDto, type TalentFlags, type TalentPublicProfile, type TalentShiftCard,
} from '@barbercue/shared';
import { list, rupees, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, when, word } from '../../../lib/talent';
import { base, Box, Btn, Check, Chip, confirmAction, DateTimeField, Expand, Facts, Input, istToday, istToIso, Loading, Note, Row, Select, Split, Tiles, TopNote, Txt } from '../kit';
import { QrMatrixView } from '../QrMatrixView';
import { Ask } from './Hiring';
import { Empty, ErrorNote, missing, num, Phone, ProCard, professionOptions, Timeline, TitleChip, wordOptions } from './Profile';
import { hiText } from '../../../lib/hi-text';

type P = { e: TalentEmployerDto };
export type Act = (path: string, body?: unknown) => Promise<boolean>;
type Side = 'EMPLOYER' | 'PROFESSIONAL';
const GROUPS: { id: string; st: TalentBookingStatus[] }[] = [
  { id: 'waiting', st: ['APPLIED', 'SELECTED'] }, { id: 'upcoming', st: ['ACCEPTED', 'ARRIVAL_PENDING'] }, { id: 'active', st: ['CHECKED_IN', 'STARTED'] }, { id: 'toPay', st: ['COMPLETED', 'PAYMENT_PENDING'] },
  { id: 'disputes', st: ['DISPUTED'] }, { id: 'done', st: ['CLOSED', 'DISPUTE_RESOLVED'] }, { id: 'cancelled', st: ['DECLINED', 'WITHDRAWN', 'EXPIRED', 'CANCELLED_BY_EMPLOYER', 'CANCELLED_BY_PROFESSIONAL', 'NO_SHOW_PROFESSIONAL', 'NO_SHOW_EMPLOYER'] },
];
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

export function ShiftFacts({ c }: { c: TalentShiftCard }) {
  const { t, hi, prof } = useTalentCopy();
  const hour = hi ? hiText('घंटा') : 'hour';
  return (
    <View style={base.gap}>
      <Split><View style={base.grow}><Txt kind="h2">{c.title}</Txt></View>{c.urgent && <Chip tone="hot" text={t('urgent')} />}</Split>
      <Txt kind="muted">{prof(c.profession)} · {c.employerName}{c.verified ? ' ✓' : ''} · {[c.locality, c.city].filter(Boolean).join(', ')}{c.distanceKm !== null ? ` · ${c.distanceKm} ${t('away')}` : ''}</Txt>
      <Txt kind="strong">{when(c.startsAt)} – {clock(c.endsAt)}</Txt>
      <Txt kind="strong">{rupees(c.ratePaise)}{c.payType === 'HOURLY' ? ` / ${hour}` : ` ${hi ? hiText('पूरी शिफ्ट') : 'for the shift'}`}</Txt>
      <Row>
        <Chip text={word(c.kind, hi)} />
        {c.breakMinutes > 0 && <Chip text={`${c.breakMinutes} min ${t('breakTime')}`} />}
        {c.travelPaise > 0 && <Chip text={`${t('travel')} ${rupees(c.travelPaise)}`} />}
        {c.overtimeRatePaise > 0 && <Chip text={`${t('overtime')} ${rupees(c.overtimeRatePaise)} / ${hour}`} />}
        {c.meals && <Chip text={t('food')} />}
      </Row>
      <Txt kind="muted">{t('cancelTerms')}: {c.freeCancelHours} h · {c.lateCancelPaise ? `${t('lateCancel')} ${rupees(c.lateCancelPaise)}` : t('noLateCancel')}</Txt>
    </View>
  );
}

function BookingCard({ b, act, reload, busy, side, onCode }: { b: TalentBookingDto; act: Act; reload: () => void; busy: boolean; side: Side; onCode?: () => void }) {
  const { t, hi } = useTalentCopy();
  const boss = side === 'EMPLOYER';
  const [now] = useState(() => Date.now());
  const [code, setCode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const path = `bookings/${b.id}`;
  const started = now > new Date(b.startsAt).getTime();
  const a = b.attendance;
  const issue = (p: 'in' | 'out') => void talentSend<{ code: string }>(`${path}/code/${p}`, {}).then((c) => { setCode(c.code); setErr(null); }).catch((e: unknown) => setErr(talentError(e)));
  const go = (label: string, what: string, body?: unknown) => <Btn kind="primary" label={label} disabled={busy} onPress={() => void act(what, body)} />;
  return (
    <Box>
      <Row><Chip tone={['ACCEPTED', 'STARTED', 'CLOSED'].includes(b.status) ? 'ok' : 'plain'} text={word(b.status, hi)} />{b.late && <Chip tone="hot" text={t('lateNotice')} />}</Row>
      <ShiftFacts c={{ ...b.shift, startsAt: b.startsAt, endsAt: b.endsAt }} />
      {boss && b.professional && <ProCard p={b.professional} />}
      <Phone phone={b.phone} />
      {!boss && !!b.addressLine && <Note text={b.addressLine} />}
      {!!b.reason && <Txt kind="muted">{b.reason}</Txt>}
      {err && <Note tone="bad" text={err} />}
      {b.status === 'APPLIED' && (boss ? go(t('choose'), `${path}/select`) : <Btn label={t('withdrawShift')} disabled={busy} onPress={() => void act(`${path}/withdraw`)} />)}
      {b.status === 'SELECTED' && !!b.acceptBy && <Txt kind="muted">{t('acceptBefore')} {when(b.acceptBy)}</Txt>}
      {!boss && b.status === 'SELECTED' && <Row>{go(t('acceptShift'), `${path}/answer`, { approve: true })}<Btn label={t('decline')} disabled={busy} onPress={() => void act(`${path}/answer`, { approve: false })} /></Row>}
      {!boss && onCode && ['ACCEPTED', 'ARRIVAL_PENDING', 'STARTED'].includes(b.status) && !a?.outAt && <Btn kind="primary" label={t('enterCode')} onPress={onCode} />}
      {boss && ['ACCEPTED', 'ARRIVAL_PENDING'].includes(b.status) && <Btn kind="primary" label={t('showInCode')} onPress={() => issue('in')} />}
      {boss && b.status === 'CHECKED_IN' && go(t('confirmArrived'), `${path}/start`)}
      {boss && b.status === 'STARTED' && !a?.outAt && <Btn kind="primary" label={t('showOutCode')} onPress={() => issue('out')} />}
      {code && <Box><QrMatrixView value={`https://fastque.com/talent/attend?code=${code}`} label={code} size={190} /><Txt kind="big">{code}</Txt><Txt kind="muted">{t('codeHelp')}</Txt><Btn label={t('back')} onPress={() => { setCode(null); reload(); }} /></Box>}
      {a && (a.inAt || a.outAt) && <Txt kind="muted">{t('inTime')} {a.inAt ? when(a.inAt) : '—'} · {t('outTime')} {a.outAt ? when(a.outAt) : '—'}{a.workedMinutes !== null ? ` · ${Math.floor(a.workedMinutes / 60)} h ${a.workedMinutes % 60} min` : ''}{a.distanceM !== null ? ` · ${a.distanceM} m` : ''}</Txt>}
      {!boss && b.status === 'STARTED' && !!a?.outAt && <Txt kind="muted">{t('waitHours')}</Txt>}
      {boss && b.status === 'STARTED' && !!a?.outAt && <OneNumber label={`${t('breakTime')} (min)`} start={String(b.shift.breakMinutes)} button={t('confirmHours')} primary save={(v) => void act(`${path}/hours`, { breakMinutes: num(v) })} />}
      {b.changes.filter((c) => c.status === 'PENDING').map((c) => (
        <Box key={c.id}>
          <Txt>{c.kind === 'EXTENSION' ? `${t('extension')}: ${c.minutes} min` : `${t('correction')}: ${c.inAt ? when(c.inAt) : ''} – ${c.outAt ? when(c.outAt) : '…'}${c.reason ? ` · ${c.reason}` : ''}`}</Txt>
          {c.proposedBy === side ? <Txt kind="muted">{t('waitOther')}</Txt> : <Row>{go(t('agree'), `bookings/changes/${c.id}`, { approve: true })}<Btn label={t('decline')} disabled={busy} onPress={() => void act(`bookings/changes/${c.id}`, { approve: false })} /></Row>}
        </Box>
      ))}
      {['CHECKED_IN', 'STARTED'].includes(b.status) && !a?.outAt && <Expand label={t('extension')}><OneNumber label={t('minutes')} start="30" button={t('proposeIt')} save={(v) => void act(`${path}/extension`, { minutes: num(v) })} /></Expand>}
      {['ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED'].includes(b.status) && started && <CorrectForm b={b} save={(x) => void act(`${path}/correction`, x)} />}
      {b.payment && <Payment b={b} act={act} busy={busy} boss={boss} />}
      {TALENT_BOOKING_CANCELLABLE.includes(b.status) && <Ask label={t('cancelShift')} busy={busy} go={(reason) => act(`${path}/cancel`, { reason })} />}
      {['ACCEPTED', 'ARRIVAL_PENDING'].includes(b.status) && started && <Btn label={t('noShow')} disabled={busy} onPress={() => confirmAction(`${t('noShow')}?`, () => void act(`${path}/no-show`), t('confirm'), t('back'))} />}
      {boss && ['CANCELLED_BY_PROFESSIONAL', 'NO_SHOW_PROFESSIONAL', 'DECLINED', 'EXPIRED'].includes(b.status) && <Btn label={t('askReplacement')} disabled={busy} onPress={() => void act(`${path}/replacement`)} />}
      {b.dispute && <Note text={`${t('dispute')}: ${word(b.dispute.reason, hi)} · ${word(b.dispute.status, hi)}\n${b.dispute.details}${b.dispute.resolution ? `\n${b.dispute.resolution}` : ''}`} />}
      {TALENT_BOOKING_DISPUTABLE.includes(b.status) && <DisputeForm save={(x) => void act(`${path}/dispute`, x)} />}
      <Expand label={t('history')}><Timeline rows={b.timeline.map((h) => `${word(h.status, hi)} · ${when(h.at)}`)} /></Expand>
    </Box>
  );
}
function OneNumber({ label, start, button, save, primary }: { label: string; start: string; button: string; save: (v: string) => void; primary?: boolean }) {
  const [v, setV] = useState(start);
  return <View style={base.gap}><Input label={label} value={v} keyboard="decimal-pad" onChange={setV} /><Btn kind={primary ? 'primary' : 'ghost'} label={button} disabled={!v.trim()} onPress={() => save(v)} /></View>;
}
function CorrectForm({ b, save }: { b: TalentBookingDto; save: (x: object) => void }) {
  const { t } = useTalentCopy();
  const [f, setF] = useState({ in: '', out: '', br: String(b.shift.breakMinutes), reason: '' });
  return (
    <Expand label={t('correction')}>
      <DateTimeField label={t('inTime')} value={f.in} onChange={(v) => setF({ ...f, in: v })} />
      <DateTimeField label={t('outTime')} value={f.out} optional onChange={(out) => setF({ ...f, out })} />
      <Input label={`${t('breakTime')} (min)`} value={f.br} keyboard="number-pad" onChange={(br) => setF({ ...f, br })} />
      <Input label={t('reason')} value={f.reason} max={400} onChange={(reason) => setF({ ...f, reason })} />
      <Btn label={t('proposeIt')} disabled={!f.in || f.reason.trim().length < 5} onPress={() => save({ inAt: istToIso(f.in), outAt: f.out ? istToIso(f.out) : null, breakMinutes: num(f.br), reason: f.reason })} />
    </Expand>
  );
}
function DisputeForm({ save }: { save: (x: object) => void }) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState({ reason: 'NOT_PAID', details: '' });
  return (
    <Expand label={t('openDispute')}>
      <Select label={t('reason')} value={f.reason} options={wordOptions(TALENT_DISPUTE_REASONS, hi)} onChange={(reason) => setF({ ...f, reason })} />
      <Input label={t('whatHappened')} value={f.details} multiline max={1500} onChange={(details) => setF({ ...f, details })} />
      <Btn kind="danger" label={t('openDispute')} disabled={f.details.trim().length < 10} onPress={() => save(f)} />
    </Expand>
  );
}
function Payment({ b, act, busy, boss }: { b: TalentBookingDto; act: Act; busy: boolean; boss: boolean }) {
  const { t, hi } = useTalentCopy();
  const p = b.payment!;
  const open = p.payablePaise - p.confirmedPaise - p.markedPaise;
  const [f, setF] = useState({ amount: String(open / 100), method: 'CASH', reference: '' });
  const rows: [string, number][] = [[t('guaranteed'), p.basePaise], [t('overtime'), p.overtimePaise], [t('travel'), p.travelPaise], [t('incentive'), p.incentivePaise]];
  return (
    <Box>
      <TitleChip title={t('payment')} chip={word(`PAY_${p.status}`, hi)} ok={p.status === 'CONFIRMED'} />
      <Txt kind="muted">{t('offlineOnly')}</Txt>
      <Facts rows={[...rows.filter((r) => r[1] > 0).map(([k, v]): [string, string] => [k, rupees(v)]), [t('payable'), rupees(p.payablePaise)], [t('received'), rupees(p.confirmedPaise)], [t('balance'), rupees(p.balancePaise)]]} />
      {p.entries.map((x) => (
        <View key={x.id} style={base.gap}>
          <Txt kind="muted">{rupees(x.amountPaise)} · {word(x.method, hi)}{x.reference ? ` · ${x.reference}` : ''} · {word(`ENTRY_${x.status}`, hi)}</Txt>
          {!boss && x.status === 'MARKED' && p.status !== 'DISPUTED' && <Row><Btn kind="primary" label={t('iReceived')} disabled={busy} onPress={() => void act(`bookings/payments/${x.id}`, { approve: true })} /><Btn label={t('notReceived')} disabled={busy} onPress={() => void act(`bookings/payments/${x.id}`, { approve: false })} /></Row>}
        </View>
      ))}
      {boss && open > 0 && p.status !== 'DISPUTED' && (
        <>
          <Input label={`${t('amount')} (₹)`} value={f.amount} keyboard="decimal-pad" onChange={(amount) => setF({ ...f, amount })} />
          <Select label={t('mode')} value={f.method} options={wordOptions(TALENT_PAYMENT_METHODS, hi)} onChange={(method) => setF({ ...f, method })} />
          <Input label={t('reference')} value={f.reference} max={80} onChange={(reference) => setF({ ...f, reference })} />
          <Btn kind="primary" label={t('iPaid')} disabled={busy || num(f.amount) < 1 || num(f.amount) * 100 > open} onPress={() => void act(`bookings/${b.id}/paid`, { amountPaise: toPaise(f.amount), method: f.method, reference: f.reference || null })} />
        </>
      )}
      {boss && b.status === 'PAYMENT_PENDING' && <OneNumber label={`${t('incentive')} (₹)`} start={String(p.incentivePaise / 100)} button={t('saveChanges')} save={(v) => void act(`bookings/${b.id}/incentive`, { incentivePaise: toPaise(v) })} />}
    </Box>
  );
}

/** Shift bookings by stage, for the employer or for the professional. */
export function BookingGroups({ bookings, ...rest }: { bookings: TalentBookingDto[]; act: Act; reload: () => void; busy: boolean; side: Side; onCode?: () => void }) {
  const { t } = useTalentCopy();
  return (
    <>
      {GROUPS.map((g) => {
        const rows = bookings.filter((b) => g.st.includes(b.status));
        if (!rows.length) return null;
        const title = `${t(`g_${g.id}` as TalentCopyKey)} (${rows.length})`;
        const cards = rows.map((b) => <BookingCard key={b.id + b.status + b.changes.length + (b.payment?.entries.length ?? 0) + (b.attendance?.outAt ?? '')} b={b} {...rest} />);
        return ['done', 'cancelled'].includes(g.id) ? <Expand key={g.id} label={title}>{cards}</Expand> : <View key={g.id} style={base.gap}><Txt kind="h2">{title}</Txt>{cards}</View>;
      })}
    </>
  );
}
/** One change at a time; the reason of a refused one is kept for the page to show. */
export function useTalentAct(reload: () => void): { act: Act; busy: boolean; msg: string | null } {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act: Act = async (path, body) => {
    setMsg(null);
    setBusy(true);
    try {
      await talentSend(path, body ?? {});
      reload();
      return true;
    } catch (x) {
      setMsg(talentError(x));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { act, busy, msg };
}

export function EmployerInstant({ e }: P) {
  const { t, hi } = useTalentCopy();
  const { data: flags, error: flagError, reload: reloadFlags } = useTalentLoad<TalentFlags>('public/flags');
  const { data, error, reload } = useTalentLoad<{ shifts: (TalentShiftCard & { waiting: number })[]; bookings: TalentBookingDto[] }>(`employers/${e.id}/instant`);
  const { act, busy, msg } = useTalentAct(reload);
  if (error || flagError) return <ErrorNote error={error ?? flagError} retry={() => { reload(); reloadFlags(); }} />;
  if (!data || !flags) return <Loading />;
  const live = data.shifts.filter((x) => ['PUBLISHED', 'FILLED'].includes(x.status));
  return (
    <View style={base.gap}>
      <Tiles items={[[t('liveShifts'), live.length], [t('g_waiting'), data.shifts.reduce((n, x) => n + x.waiting, 0)], [t('balance'), rupees(data.bookings.reduce((n, b) => n + (b.payment?.balancePaise ?? 0), 0))]]} />
      {flags.instantHiring ? <><Expand primary label={t('postShift')}><ShiftForm e={e} done={reload} /></Expand><Expand label={t('nearby')}><Nearby e={e} /></Expand></> : <Note text={t('instantSoon')} />}
      {live.length > 0 && <Txt kind="h2">{t('liveShifts')}</Txt>}
      {live.map((c) => <Box key={c.id}><Row><Chip text={word(c.status, hi)} /></Row><ShiftFacts c={c} /><Txt kind="muted">{c.placesLeft} / {c.positions} {t('placesLeft')} · {c.waiting} {t('g_waiting')}</Txt><Ask label={t('cancelShift')} busy={busy} go={(reason) => act(`employers/${e.id}/instant/${c.id}/cancel`, { reason })} /></Box>)}
      <TopNote tone="bad" text={msg} />
      <BookingGroups bookings={data.bookings} side="EMPLOYER" act={act} reload={reload} busy={busy} />
      {!data.shifts.length && <Empty text={t('nothingYet')} />}
    </View>
  );
}
function Nearby({ e }: P) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<{ professional: TalentPublicProfile; availableNow: boolean; distanceKm: number | null }[]>(e.status === 'APPROVED' ? `employers/${e.id}/instant/nearby` : null);
  if (e.status !== 'APPROVED') return <Empty text={word(e.status, hi)} />;
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty text={t('noPros')} />;
  return <View style={base.gap}><Txt kind="muted">{t('nearbyNote')}</Txt>{data.map((x) => <ProCard key={x.professional.id} p={x.professional}><Row>{x.availableNow && <Chip tone="ok" text={t('availableNow')} />}{x.distanceKm !== null && <Chip text={`~${x.distanceKm} km`} />}</Row></ProCard>)}</View>;
}
function ShiftForm({ e, done }: P & { done: () => void }) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState({
    kind: 'HOURLY', title: '', profession: '', skills: '', description: '', city: e.city, locality: e.locality ?? '', addressLine: e.addressLine, startsAt: '', endsAt: '', breakMinutes: '0', positions: '1',
    payType: 'HOURLY', rate: '', ot: '0', travel: '0', late: '0', freeCancelHours: '6', meals: false, mode: 'SELECT', acceptMinutes: '120', repeatDays: '1',
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  type Text = Exclude<keyof typeof f, 'meals'>;
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  const text = (k: Text, label: string, extra: Partial<React.ComponentProps<typeof Input>> = {}) => <Input key={k} label={label} value={f[k]} onChange={(v) => set({ [k]: v })} {...extra} />;
  const n = { keyboard: 'decimal-pad' } as const;
  const send = () => {
    const left = missing([
      [t('jobTitle'), f.title.trim().length >= 4], [t('profession'), !!f.profession], [t('from'), !!f.startsAt], [t('to'), !!f.endsAt && f.endsAt > f.startsAt], [t('openings'), num(f.positions) >= 1],
      [`${t('guaranteed')} (₹)`, num(f.rate) >= 1], [t('city'), !!f.city.trim()], [t('exactAddress'), f.addressLine.trim().length >= 5], [`${t('description')} (20+)`, f.description.trim().length >= 20],
    ], hi);
    if (left) { setMsg({ ok: false, text: left }); return; }
    setMsg(null);
    setBusy(true);
    talentSend(`employers/${e.id}/instant`, {
      kind: f.kind, title: f.title, profession: f.profession, skills: list(f.skills), description: f.description, city: f.city, locality: f.locality || null, addressLine: f.addressLine,
      startsAt: istToIso(f.startsAt), endsAt: istToIso(f.endsAt), breakMinutes: num(f.breakMinutes), positions: num(f.positions), payType: f.payType, ratePaise: toPaise(f.rate), overtimeRatePaise: toPaise(f.ot) ?? 0,
      travelPaise: toPaise(f.travel) ?? 0, lateCancelPaise: toPaise(f.late) ?? 0, freeCancelHours: num(f.freeCancelHours), meals: f.meals, mode: f.mode, acceptMinutes: num(f.acceptMinutes), repeatDays: num(f.repeatDays),
    }).then(() => { set({ title: '', description: '', startsAt: '', endsAt: '' }); setMsg({ ok: true, text: t('shiftPosted') }); done(); }).catch((x: unknown) => setMsg({ ok: false, text: talentError(x) })).finally(() => setBusy(false));
  };
  return (
    <Box>
      <Select label={t('jobType')} value={f.kind} options={wordOptions(TALENT_SHIFT_KINDS, hi)} onChange={(kind) => set({ kind })} />
      {text('title', t('jobTitle'), { max: 120 })}
      <Select label={t('profession')} value={f.profession} options={professionOptions(hi)} onChange={(profession) => set({ profession })} />
      {text('skills', t('skills'))}
      <DateTimeField label={t('from')} value={f.startsAt} min={istToday()} onChange={(startsAt) => set({ startsAt })} />
      <DateTimeField label={t('to')} value={f.endsAt} min={f.startsAt.slice(0, 10) || istToday()} onChange={(endsAt) => set({ endsAt })} />
      {text('breakMinutes', `${t('breakTime')} (min)`, n)}{text('positions', t('openings'), n)}
      <Select label={t('payKind')} value={f.payType} options={[{ id: 'HOURLY', label: hi ? hiText('प्रति घंटा') : 'Per hour' }, { id: 'FIXED', label: hi ? hiText('पूरी शिफ्ट') : 'Fixed for the shift' }]} onChange={(payType) => set({ payType })} />
      {text('rate', `${t('guaranteed')} (₹)`, n)}{text('ot', `${t('overtime')} (₹ / h)`, n)}{text('travel', `${t('travel')} (₹)`, n)}{text('late', `${t('lateCancel')} (₹)`, n)}{text('freeCancelHours', t('freeCancel'), n)}
      <Select label={t('howChosen')} value={f.mode} options={[{ id: 'SELECT', label: t('iChoose') }, { id: 'INSTANT', label: t('firstTakes') }]} onChange={(mode) => set({ mode })} />
      {f.mode === 'SELECT' && text('acceptMinutes', t('acceptMinutes'), n)}{text('repeatDays', t('repeatDays'), n)}
      {text('city', t('city'))}{text('locality', t('locality'))}{text('addressLine', t('exactAddress'))}{text('description', t('description'), { multiline: true, max: 2000 })}
      <Check label={t('food')} checked={f.meals} onChange={(meals) => set({ meals })} />
      <Txt kind="muted">{t('noPromise')}</Txt>
      {msg && <Note tone={msg.ok ? 'good' : 'bad'} text={msg.text} />}
      <Btn kind="primary" label={t('postShift')} disabled={busy || e.status !== 'APPROVED'} onPress={send} />
    </Box>
  );
}
