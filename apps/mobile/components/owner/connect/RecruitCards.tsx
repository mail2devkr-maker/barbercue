import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { payableHours, type ConnectMessageDto, type RecruitShiftTerms, type RecruitTerms } from '@barbercue/shared';
import { connectErrorText, whenLabel } from '../../../lib/connect';
import {
  PAY_UNIT, recruitApi, rupeesFromPaise,
  type RecruitAgreementDto, type RecruitContextDto, type RecruitInterviewDto, type RecruitJobDto, type RecruitOffer, type RecruitShiftDto,
} from '../../../lib/connect-recruitment';
import { AskReason, base, Box, Btn, Check, Chip, confirmAction, DateField, DateTimeField, dayText, Expand, Facts, Input, isoToIst, istPlus, istToIso, Note, Row, Select, Split, TimeField, timeText, Txt, TopNote } from '../kit';
import { lower, type Run, type Side } from './MessageBubble';

/** Job chats: the salon's side, and the professional's side in the customer app. The `can` flags from the server decide which buttons exist. */
const conv = (id: string) => `conversations/${id}`;
const tone = (x: string) => (['CONFIRMED', 'COMPLETED'].includes(x) ? 'ok' : ['DECLINED', 'WITHDRAWN', 'EXPIRED', 'CANCELLED', 'NO_SHOW'].includes(x) ? 'hot' : 'plain');
const paise = (s: string) => Math.round((Number(s) || 0) * 100);

export function useRecruitData(conversationId: string, enabled: boolean, lastSeq: number) {
  const [data, setData] = useState<{ offers: RecruitOffer[]; interviews: RecruitInterviewDto[]; agreements: Record<string, RecruitAgreementDto> }>({ offers: [], interviews: [], agreements: {} });
  const reload = useCallback(async () => {
    if (!enabled) return;
    const [offers, interviews] = await Promise.all([
      recruitApi<RecruitOffer[]>(`${conv(conversationId)}/offers`).catch(() => []),
      recruitApi<RecruitInterviewDto[]>(`${conv(conversationId)}/interviews`).catch(() => []),
    ]);
    const list = await Promise.all(offers.filter((x) => x.agreementId).map((x) => recruitApi<RecruitAgreementDto>(`${conv(conversationId)}/agreements/${x.agreementId}`).catch(() => null)));
    setData({ offers, interviews, agreements: Object.fromEntries(list.flatMap((a) => (a ? [[a.id, a]] : []))) });
  }, [conversationId, enabled]);
  useEffect(() => {
    // Deferred so a burst of new messages becomes one fetch.
    const t = setTimeout(() => void reload(), 150);
    return () => clearTimeout(t);
  }, [reload, lastSeq]);
  return { ...data, reload };
}

/** Only the newest message about an offer, interview or agreement shows the live card. */
export function RecruitCardMessage({ m, side = 'SALON', data, conversationId, run, latest, onJob }: { side?: Side; onJob?: (jobId: string) => void; m: ConnectMessageDto; data: ReturnType<typeof useRecruitData>; conversationId: string; run: Run; latest: boolean }) {
  const card = (m.meta?.card ?? {}) as { type?: string; id?: string | null };
  if (card.type === 'JOB' && card.id) return <JobMini id={card.id} body={m.body} onJob={onJob} />;
  if (latest && card.id) {
    const offer = card.type === 'SHIFT_OFFER' ? data.offers.find((x) => x.id === card.id) : undefined;
    if (offer) return <OfferCard o={offer} side={side} conversationId={conversationId} run={run} />;
    const agreement = card.type === 'AGREEMENT' ? data.agreements[card.id] : undefined;
    if (agreement) return <AgreementCard a={agreement} conversationId={conversationId} run={run} note={m.body} />;
    const interview = card.type === 'INTERVIEW' ? data.interviews.find((x) => x.id === card.id) : undefined;
    if (interview) return <InterviewCard i={interview} side={side} conversationId={conversationId} run={run} />;
  }
  return <Box><Txt kind="muted">FastQue · automatic message</Txt><Txt>{m.body}</Txt></Box>;
}

function JobMini({ id, body, onJob }: { id: string; body: string | null; onJob?: (jobId: string) => void }) {
  const [job, setJob] = useState<RecruitJobDto | null>(null);
  useEffect(() => {
    let alive = true;
    void recruitApi<{ job: RecruitJobDto }>(`jobs/${id}`).then((r) => { if (alive) setJob(r.job); }).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);
  return (
    <Box>
      <Txt kind="muted">FastQue · job attached to this conversation</Txt>
      {job ? <><Txt kind="strong">💼 {job.title}</Txt><Txt kind="muted">{job.employmentLabel} · {rupeesFromPaise(job.payMinPaise)}–{rupeesFromPaise(job.payMaxPaise)}/{PAY_UNIT[job.payUnit] ?? job.payUnit}{job.hours ? ` · ${job.hours}` : ''}</Txt>{onJob && <Row><Btn label="View job" onPress={() => onJob(job.id)} /></Row>}</> : <Txt>{body}</Txt>}
    </Box>
  );
}

function Terms({ t, vacancies, expiresAt }: { t: RecruitTerms; vacancies: number | null; expiresAt: string | null }) {
  const expires: [string, string | null] = ['Offer expires', expiresAt && whenLabel(expiresAt)];
  return t.kind === 'SHIFT' ? (
    <Facts rows={[
      ['Date', dayText(t.date)], ['Time', `${timeText(t.startTime)} – ${timeText(t.endTime)}`], ['Payable hours', `${payableHours(t)} h`],
      ['Hourly rate', t.hourlyRatePaise != null ? rupeesFromPaise(t.hourlyRatePaise) : null], ['Guaranteed total', rupeesFromPaise(t.totalPaise)],
      ['Report by', t.reportingTime && timeText(t.reportingTime)], ['Vacancies left', vacancies != null ? String(vacancies) : null], expires, ['Incentives', t.incentives],
    ]} />
  ) : (
    <Facts rows={[
      ['Type', t.employmentType.replace('_', '-').toLowerCase()], ['Pay', `${rupeesFromPaise(t.payPaise)}/${PAY_UNIT[t.payUnit]}`], ['Days', t.days.join(', ')],
      ['Hours', t.startTime && t.endTime ? `${timeText(t.startTime)} – ${timeText(t.endTime)}` : null], ['Joining', t.joiningDate && dayText(t.joiningDate)],
      ['Accommodation', t.accommodation != null ? (t.accommodation ? 'Yes' : 'No') : null], ['Incentives', t.incentives], ['Benefits', t.benefits], expires,
    ]} />
  );
}

function OfferCard({ o, side, conversationId, run }: { o: RecruitOffer; side: Side; conversationId: string; run: Run }) {
  const [counter, setCounter] = useState<null | 'TIME' | 'PAY'>(null);
  const cur = o.revisions[o.revisions.length - 1];
  const t = cur?.terms;
  const path = `${conv(conversationId)}/offers/${o.id}`;
  const decide = (action: string, reason?: string) => void run(() => recruitApi(`${path}/decision`, 'POST', { action, version: o.currentVersion, reason: reason || undefined }));
  return (
    <Box>
      <Split><View style={base.grow}><Txt kind="strong">{o.kind === 'SHIFT' ? '🗓️ Shift offer' : '📝 Job offer'}{o.shift?.emergencyReplacement ? ' · emergency' : ''}</Txt></View><Chip text={`${lower(o.status)} · v${o.currentVersion}`} tone={tone(o.status)} /></Split>
      {side === 'CUSTOMER' && <Txt kind="muted">{[o.salon.name, o.salon.city, o.salon.address].filter(Boolean).join(' · ')}</Txt>}
      {t && <Terms t={t} vacancies={o.shift ? o.shift.vacancies - o.shift.filled : null} expiresAt={o.expiresAt} />}
      {o.revisions.length > 1 && <Expand label={`History (${o.revisions.length} versions)`}>{o.revisions.map((r) => <Txt key={r.version} kind="muted">v{r.version} · {r.proposedBy === 'SALON' ? 'Salon' : 'Professional'} · {r.line}</Txt>)}</Expand>}
      {Array.isArray(o.conflicts) && o.conflicts.length > 0 && <Note tone="bad" text={`This clashes with ${o.conflicts.length} confirmed shift${o.conflicts.length > 1 ? 's' : ''} you already have (${o.conflicts.map((c) => whenLabel(c.startsAt)).join(', ')}).`} />}
      {o.conflicts === true && <Note text="This professional already has a confirmed shift at an overlapping time." />}
      {o.status === 'AGREED' && side === 'SALON' && <Txt kind="muted">You accepted v{o.currentVersion}. Waiting for the professional to confirm.</Txt>}
      {o.status === 'OPEN' && !o.can.accept && !o.can.confirm && <Txt kind="muted">Waiting for the {side === 'SALON' ? 'professional' : 'salon'} to respond.</Txt>}
      <Row>
        {o.can.confirm && <Btn label="Confirm booking" kind="primary" onPress={() => confirmAction(`Confirm and book: ${cur?.line}?`, () => decide('CONFIRM'))} />}
        {o.can.accept && <Btn label="Accept" kind="primary" onPress={() => confirmAction(`Accept version ${o.currentVersion}: ${cur?.line}?`, () => decide('ACCEPT'))} />}
        {o.can.counter && t?.kind === 'SHIFT' && <Btn label="Request different timing" onPress={() => setCounter('TIME')} />}
        {o.can.counter && <Btn label="Propose different pay" onPress={() => setCounter('PAY')} />}
        {o.can.withdraw && <Btn label="Withdraw" onPress={() => confirmAction('Withdraw this offer?', () => decide('WITHDRAW'))} />}
      </Row>
      {o.can.decline && <AskReason label="Decline" reasonLabel="Reason (optional)" min={0} onSubmit={(r) => decide('DECLINE', r)} />}
      {counter && t && <CounterForm key={`${counter}${o.currentVersion}`} t={t} focus={counter} onCancel={() => setCounter(null)} onSubmit={(terms) => void run(async () => { await recruitApi(`${path}/counter`, 'POST', { baseVersion: o.currentVersion, terms }); setCounter(null); }, 'Counter-offer sent.')} />}
    </Box>
  );
}

function CounterForm({ t, focus, onSubmit, onCancel }: { t: RecruitTerms; focus: 'TIME' | 'PAY'; onSubmit: (t: RecruitTerms) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<RecruitTerms>(t);
  const [pay, setPay] = useState(String((t.kind === 'SHIFT' ? t.totalPaise : t.payPaise) / 100));
  const set = (patch: Partial<RecruitTerms>) => setDraft((d) => ({ ...d, ...patch }) as RecruitTerms);
  const amount = (label: string) => <Input label={label} value={pay} onChange={setPay} keyboard="decimal-pad" />;
  return (
    <Box>
      <Txt kind="strong">{focus === 'TIME' ? 'Different timing' : 'Different compensation'}</Txt>
      {draft.kind === 'SHIFT' ? (
        <>
          {focus === 'TIME' && <><DateField label="Date" value={draft.date} onChange={(date) => set({ date })} /><View style={base.pair}><View style={base.grow}><TimeField label="Start" value={draft.startTime} onChange={(startTime) => set({ startTime })} /></View><View style={base.grow}><TimeField label="End" value={draft.endTime} onChange={(endTime) => set({ endTime })} /></View></View></>}
          {amount('Total ₹')}
        </>
      ) : (
        <>
          {amount('Pay ₹')}
          <DateField label="Joining" value={draft.joiningDate ?? ''} optional onChange={(d) => set({ joiningDate: d || undefined })} />
          <Input label="Incentives" value={draft.incentives ?? ''} max={300} onChange={(v) => set({ incentives: v || undefined })} />
          <Check label="Accommodation" checked={!!draft.accommodation} onChange={(accommodation) => set({ accommodation })} />
        </>
      )}
      <Input label="Note" value={draft.note ?? ''} max={500} onChange={(v) => set({ note: v || undefined })} />
      <Row><Btn label="Send counter-offer" kind="primary" onPress={() => onSubmit((draft.kind === 'SHIFT' ? { ...draft, totalPaise: paise(pay) } : { ...draft, payPaise: paise(pay) }) as RecruitTerms)} /><Btn label="Cancel" onPress={onCancel} /></Row>
      <Txt kind="muted">The posted job is not changed. Each counter is a new numbered version.</Txt>
    </Box>
  );
}

const STARS = [5, 4, 3, 2, 1].map((n) => ({ id: String(n), label: '★'.repeat(n) }));
function AgreementCard({ a, conversationId, run, note }: { a: RecruitAgreementDto; conversationId: string; run: Run; note: string | null }) {
  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const path = `${conv(conversationId)}/agreements/${a.id}`;
  const act = (action: string, reason?: string) => void run(() => recruitApi(`${path}/action`, 'POST', { action, reason }));
  return (
    <Box>
      <Txt kind="muted">FastQue · confirmed terms (version {a.version})</Txt>
      <Split><View style={base.grow}><Txt kind="strong">✅ {a.kind === 'SHIFT' ? 'Confirmed shift' : 'Employment summary'}</Txt></View><Chip text={lower(a.status)} tone={tone(a.status)} /></Split>
      {!!note && <Txt kind="muted">{note}</Txt>}
      <Terms t={a.terms} vacancies={null} expiresAt={null} />
      {!!a.paymentMarkedAt && <Txt kind="muted">Marked paid {whenLabel(a.paymentMarkedAt)}{a.paymentConfirmedAt ? ` · received confirmed ${whenLabel(a.paymentConfirmedAt)}` : ' · waiting for the professional to confirm'}</Txt>}
      {!!a.cancelReason && <Txt kind="muted">Cancelled: {a.cancelReason}</Txt>}
      <Row>
        {a.can.complete && <Btn label="Mark completed" kind="primary" onPress={() => act('COMPLETE')} />}
        {a.can.noShow && <Btn label="No-show" onPress={() => confirmAction('Record a no-show?', () => act('NO_SHOW'))} />}
        {a.can.markPaid && <Btn label="Mark paid" kind="primary" onPress={() => confirmAction(`Mark ${rupeesFromPaise(a.totalPaise)} as paid?`, () => act('MARK_PAID'))} />}
        {a.can.confirmPayment && <Btn label="I received the payment" kind="primary" onPress={() => act('CONFIRM_PAYMENT')} />}
      </Row>
      {a.can.cancel && <AskReason label="Cancel this agreement" reasonLabel="Reason for cancelling" min={1} onSubmit={(r) => act('CANCEL', r)} />}
      {a.can.feedback && (
        <Expand label="Leave feedback">
          <Select label="Your rating" value={rating} options={STARS} onChange={setRating} />
          <Input label="A short comment (optional)" value={comment} onChange={setComment} max={500} />
          <Row><Btn label="Send feedback" kind="primary" onPress={() => void run(() => recruitApi(`${path}/feedback`, 'POST', { rating: Number(rating), comment: comment.trim() || undefined }), 'Thanks for your feedback.')} /></Row>
        </Expand>
      )}
      {a.myFeedback && <Txt kind="muted">Your feedback: {'★'.repeat(a.myFeedback.rating)}</Txt>}
    </Box>
  );
}

function InterviewCard({ i, side, conversationId, run }: { i: RecruitInterviewDto; side: Side; conversationId: string; run: Run }) {
  const [resched, setResched] = useState(false);
  const path = `${conv(conversationId)}/interviews/${i.id}`;
  const decide = (action: string, reason?: string) => void run(() => recruitApi(`${path}/decision`, 'POST', { action, version: i.version, reason: reason || undefined }));
  return (
    <Box>
      <Split><View style={base.grow}><Txt kind="strong">🤝 Interview · {i.modeLabel}</Txt></View><Chip text={`${lower(i.status)} · v${i.version}`} tone={tone(i.status)} /></Split>
      <Facts rows={[['When', whenLabel(i.startsAt)], ['Length', `${i.durationMinutes} min`], ['Where', i.location], ['Proposed by', i.proposedBy === (side === 'SALON' ? 'SALON' : 'PROFESSIONAL') ? 'You' : i.proposedBy === 'SALON' ? 'Salon' : 'Professional']]} />
      {i.status === 'PROPOSED' && !i.can.confirm && <Txt kind="muted">Waiting for the other side to confirm.</Txt>}
      <Row>
        {i.can.confirm && <Btn label="Confirm" kind="primary" onPress={() => decide('CONFIRM')} />}
        {i.can.reschedule && <Btn label={i.can.confirm ? 'Propose another time' : 'Reschedule'} onPress={() => setResched(true)} />}
        {i.can.complete && <Btn label="Mark done" onPress={() => decide('COMPLETE')} />}
      </Row>
      {i.can.cancel && <AskReason label="Cancel the interview" reasonLabel="Reason (optional)" min={0} onSubmit={(r) => decide('CANCEL', r)} />}
      {resched && <InterviewForm initial={i} onCancel={() => setResched(false)} onSubmit={(b) => void run(async () => { await recruitApi(`${path}/reschedule`, 'POST', b); setResched(false); }, 'New time proposed.')} />}
    </Box>
  );
}

function InterviewForm({ initial, onSubmit, onCancel }: { initial?: RecruitInterviewDto; onSubmit: (b: object) => void; onCancel: () => void }) {
  const [mode, setMode] = useState(initial?.mode === 'PHONE' ? 'PHONE' : 'IN_PERSON');
  const [at, setAt] = useState(initial ? isoToIst(initial.startsAt) : `${istPlus(1)}T11:00`);
  const [mins, setMins] = useState(String(initial?.durationMinutes ?? 30));
  const [where, setWhere] = useState(initial?.location ?? '');
  return (
    <Box>
      <Select label="How" value={mode} onChange={setMode} options={[{ id: 'IN_PERSON', label: 'In person' }, { id: 'PHONE', label: 'Phone call' }]} />
      <DateTimeField label="Date" value={at} min={istPlus(0)} onChange={setAt} />
      <Input label="Minutes" value={mins} onChange={setMins} keyboard="number-pad" />
      {mode === 'IN_PERSON' && <Input label="Where" value={where} onChange={setWhere} placeholder="Salon address or meeting point" />}
      <Row><Btn label="Send" kind="primary" disabled={mode === 'IN_PERSON' && !where.trim()} onPress={() => onSubmit({ mode, startsAt: istToIso(at), durationMinutes: Number(mins) || 30, location: where.trim() || undefined })} /><Btn label="Cancel" onPress={onCancel} /></Row>
    </Box>
  );
}

/** Who you are talking to, with only the fields you may see. */
export function RecruitHeader({ conversationId, lastSeq }: { conversationId: string; lastSeq: number }) {
  const [c, setC] = useState<RecruitContextDto | null>(null);
  useEffect(() => {
    let alive = true;
    void recruitApi<RecruitContextDto>(`${conv(conversationId)}/context`).then((r) => { if (alive) setC(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, [conversationId, lastSeq]);
  if (!c) return null;
  const p = c.professional;
  if (c.viewerSide !== 'SALON') {
    const j = c.activeJob;
    return (
      <Box>
        <Split><View style={base.grow}><Txt kind="h2">{c.salon.name}</Txt></View>{c.salon.verified && <Chip tone="ok" text="Verified salon" />}</Split>
        <Facts rows={[
          ['Location', [c.salon.locality, c.salon.city].filter(Boolean).join(', ')], ['Active job', j && j.title],
          ['Offered pay', j && `${rupeesFromPaise(j.payMinPaise)}–${rupeesFromPaise(j.payMaxPaise)}/${PAY_UNIT[j.payUnit] ?? j.payUnit}`], ['Working hours', j && j.hours],
          ['Application', c.application && lower(c.application.status)], ['Phone', c.salon.phone], ['Type', c.categoryLabel],
        ]} />
      </Box>
    );
  }
  if (!p) return null;
  return (
    <Expand label={`${p.displayName} · ${p.professionLabel}`}>
      <Row>{p.badges.map((b) => <Chip key={b.kind} text={b.kind === 'NEXT_SHIFT' && b.at ? `Next shift ${whenLabel(b.at)}` : b.label} tone={b.kind === 'UNAVAILABLE' ? 'plain' : 'ok'} />)}</Row>
      <Facts rows={[
        ['Experience', `${p.experienceYears} yr`], ['Skills', p.skills.join(', ')],
        ['Expected pay', p.expectedPayPaise ? `${rupeesFromPaise(p.expectedPayPaise)}/${PAY_UNIT[p.expectedPayUnit ?? ''] ?? ''}` : 'Not stated'],
        ['Verification', p.phoneVerified ? 'Phone verified' : 'Not verified'], ['Completed shifts', String(p.completedShifts)],
        ['Application', c.application && lower(c.application.status)], ['Phone', p.phone ?? 'Shared only with their consent'], ['Type', c.categoryLabel],
      ]} />
      {!!p.portfolioUrl && /^https:\/\//.test(p.portfolioUrl) && <Row><Btn label="Portfolio ↗" onPress={() => void Linking.openURL(p.portfolioUrl!).catch(() => undefined)} /></Row>}
    </Expand>
  );
}

type Suggested = { id: string; payload: { date: string | null; startTime: string; endTime: string; totalPaise: number | null }; note: string };
type Summary = { confirmed: { line: string; version: number }[]; proposed: { line: string; version: number; proposedBy: string | null }[]; note: string };

/** Offer a shift or job, propose an interview, suggestions found in the chat, and the terms so far. */
export function RecruitPanel({ conversationId, side = 'SALON', onSent }: { conversationId: string; side?: Side; onSent: () => void }) {
  const [salonId, setSalonId] = useState<string | null>(null);
  const [open, setOpen] = useState<null | 'SHIFT' | 'JOB' | 'INTERVIEW'>(null);
  const [shifts, setShifts] = useState<RecruitShiftDto[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [found, setFound] = useState<Suggested[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [prefill, setPrefill] = useState<Partial<RecruitShiftTerms> | null>(null);
  const [busy, setBusy] = useState(false);
  const c = conv(conversationId);
  const salon = side === 'SALON';
  const load = useCallback(() => {
    void recruitApi<Summary>(`${c}/summary`).then(setSummary).catch(() => undefined);
    if (salon) void recruitApi<Suggested[]>(`${c}/suggestions`).then(setFound).catch(() => undefined);
    if (salonId) void recruitApi<RecruitShiftDto[]>(`salons/${salonId}/shifts`).then(setShifts).catch(() => undefined);
  }, [c, salonId, salon]);
  useEffect(() => { if (salon) void recruitApi<RecruitContextDto>(`${c}/context`).then((r) => setSalonId(r.salon.id)).catch(() => undefined); }, [c, salon]);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ text: ok, bad: false });
      setOpen(null);
      onSent();
    } catch (e) {
      setMsg({ text: connectErrorText(e), bad: true });
    } finally {
      setBusy(false);
      load();
    }
  };
  return (
    <View style={base.gap}>
      <TopNote text={msg?.text} tone={msg?.bad ? 'bad' : 'good'} />
      <Row>
        {salon && <Btn label="Offer a shift" kind="primary" disabled={!salonId} onPress={() => { setPrefill(null); setOpen('SHIFT'); }} />}
        {salon && <Btn label="Send job offer" onPress={() => setOpen('JOB')} />}
        <Btn label={salon ? 'Schedule interview' : 'Request interview'} onPress={() => setOpen('INTERVIEW')} />
      </Row>
      {open === 'SHIFT' && salonId && <ShiftOfferForm key={JSON.stringify(prefill)} salonId={salonId} shifts={shifts} prefill={prefill} busy={busy} onCancel={() => setOpen(null)} onSend={(make) => void act(async () => recruitApi(`${c}/offers`, 'POST', { kind: 'SHIFT', shiftId: await make() }), 'Shift offer sent.')} />}
      {open === 'JOB' && <JobOfferForm busy={busy} onCancel={() => setOpen(null)} onSend={(terms) => void act(() => recruitApi(`${c}/offers`, 'POST', { kind: 'EMPLOYMENT', terms }), 'Job offer sent.')} />}
      {open === 'INTERVIEW' && <InterviewForm onCancel={() => setOpen(null)} onSubmit={(b) => void act(() => recruitApi(`${c}/interviews`, 'POST', b), 'Interview proposed.')} />}
      {found.length > 0 && (
        <Box>
          <Txt kind="strong">Suggested from the chat</Txt>
          {found.map((x) => (
            <View key={x.id} style={base.gap}>
              <Txt>{x.payload.date ? dayText(x.payload.date) : 'Date?'} · {timeText(x.payload.startTime)} – {timeText(x.payload.endTime)}{x.payload.totalPaise ? ` · ${rupeesFromPaise(x.payload.totalPaise)}` : ''}</Txt>
              <Row>
                <Btn label="Review as offer" onPress={() => { setPrefill({ date: x.payload.date ?? istPlus(1), startTime: x.payload.startTime, endTime: x.payload.endTime, totalPaise: x.payload.totalPaise ?? 0 }); setOpen('SHIFT'); }} />
                <Btn label="Dismiss" onPress={() => void act(() => recruitApi(`${c}/suggestions/${x.id}/dismiss`, 'POST'), 'Dismissed.')} />
              </Row>
            </View>
          ))}
          <Txt kind="muted">{found[0].note}</Txt>
        </Box>
      )}
      {summary && (
        <Box>
          <Txt kind="strong">Terms summary</Txt>
          <Txt kind="muted">Confirmed</Txt>
          {summary.confirmed.length ? summary.confirmed.map((x, i) => <Txt key={i}>✅ {x.line} (v{x.version})</Txt>) : <Txt kind="muted">Nothing confirmed yet.</Txt>}
          <Txt kind="muted">Proposed, not agreed</Txt>
          {summary.proposed.length ? summary.proposed.map((x, i) => <Txt key={i}>⏳ {x.line} (v{x.version}{x.proposedBy ? `, by ${x.proposedBy === 'SALON' ? 'salon' : 'professional'}` : ''})</Txt>) : <Txt kind="muted">No open proposals.</Txt>}
          <Txt kind="muted">{summary.note}</Txt>
        </Box>
      )}
    </View>
  );
}

function ShiftOfferForm({ salonId, shifts, prefill, busy, onSend, onCancel }: { salonId: string; shifts: RecruitShiftDto[]; prefill: Partial<RecruitShiftTerms> | null; busy: boolean; onSend: (make: () => Promise<string>) => void; onCancel: () => void }) {
  const [now] = useState(() => Date.now());
  const open = shifts.filter((x) => x.status === 'OPEN' && x.remaining > 0 && new Date(x.startsAt).getTime() > now);
  const [pick, setPick] = useState(prefill ? 'new' : open[0]?.id ?? 'new');
  const [f, setF] = useState({ title: 'Shift cover', date: prefill?.date ?? istPlus(1), start: prefill?.startTime ?? '10:00', end: prefill?.endTime ?? '15:00', total: String((prefill?.totalPaise ?? 100_000) / 100), vacancies: '1', report: '', emergency: false });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  // A shift that was created but whose offer failed is reused on the next try, never created twice.
  const make = async () => {
    if (pick !== 'new') return pick;
    const sh = await recruitApi<RecruitShiftDto>(`salons/${salonId}/shifts`, 'POST', {
      title: f.title.trim(), vacancies: Number(f.vacancies) || 1, emergencyReplacement: f.emergency, expiresInHours: 24,
      terms: { kind: 'SHIFT', date: f.date, startTime: f.start, endTime: f.end, totalPaise: paise(f.total), reportingTime: f.report || undefined },
    });
    setPick(sh.id);
    return sh.id;
  };
  return (
    <Box>
      <Select label="Shift" value={pick} onChange={setPick} options={[...open.map((x) => ({ id: x.id, label: `${x.title} · ${x.line} · ${x.remaining} left` })), { id: 'new', label: 'New shift…' }]} placeholder="The shift you just created" />
      {pick === 'new' && (
        <>
          <Input label="Title" value={f.title} max={120} onChange={(title) => set({ title })} />
          <DateField label="Date" value={f.date} min={istPlus(0)} onChange={(date) => set({ date })} />
          <View style={base.pair}><View style={base.grow}><TimeField label="Start" value={f.start} onChange={(start) => set({ start })} /></View><View style={base.grow}><TimeField label="End" value={f.end} onChange={(end) => set({ end })} /></View></View>
          <Input label="Guaranteed ₹" value={f.total} keyboard="decimal-pad" onChange={(total) => set({ total })} />
          <Input label="Vacancies" value={f.vacancies} keyboard="number-pad" onChange={(vacancies) => set({ vacancies })} />
          <TimeField label="Report by" value={f.report} optional onChange={(report) => set({ report })} />
          <Check label="Emergency replacement" checked={f.emergency} onChange={(emergency) => set({ emergency })} />
        </>
      )}
      <Row><Btn label="Send offer" kind="primary" disabled={busy} onPress={() => onSend(make)} /><Btn label="Cancel" onPress={onCancel} /></Row>
    </Box>
  );
}

function JobOfferForm({ busy, onSend, onCancel }: { busy: boolean; onSend: (t: RecruitTerms) => void; onCancel: () => void }) {
  const [f, setF] = useState({ type: 'FULL_TIME', pay: '20000', unit: 'MONTH', joining: istPlus(7), stay: false, incentives: '' });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <Box>
      <Select label="Type" value={f.type} onChange={(type) => set({ type })} options={[{ id: 'FULL_TIME', label: 'Full-time' }, { id: 'PART_TIME', label: 'Part-time' }, { id: 'FREELANCE', label: 'Freelance' }]} />
      <View style={base.pair}>
        <View style={base.grow}><Input label="Pay ₹" value={f.pay} keyboard="decimal-pad" onChange={(pay) => set({ pay })} /></View>
        <View style={base.grow}><Select label="Per" value={f.unit} onChange={(unit) => set({ unit })} options={[{ id: 'MONTH', label: 'month' }, { id: 'DAY', label: 'day' }, { id: 'HOUR', label: 'hour' }]} /></View>
      </View>
      <DateField label="Joining" value={f.joining} min={istPlus(0)} onChange={(joining) => set({ joining })} />
      <Input label="Incentives" value={f.incentives} max={300} onChange={(incentives) => set({ incentives })} />
      <Check label="Accommodation provided" checked={f.stay} onChange={(stay) => set({ stay })} />
      <Row><Btn label="Send job offer" kind="primary" disabled={busy} onPress={() => onSend({ kind: 'EMPLOYMENT', employmentType: f.type, payUnit: f.unit, payPaise: paise(f.pay), days: [], joiningDate: f.joining, accommodation: f.stay, incentives: f.incentives.trim() || undefined } as RecruitTerms)} /><Btn label="Cancel" onPress={onCancel} /></Row>
    </Box>
  );
}
