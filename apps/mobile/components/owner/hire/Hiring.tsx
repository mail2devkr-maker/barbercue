import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  TALENT_EMPLOYER_STAGE_NEXT, TALENT_OPEN_STAGES, TALENT_OUTCOMES, TALENT_PIPELINE,
  type TalentApplicationDetail, type TalentBoardCard, type TalentEmployerDto, type TalentEmployerVacancy, type TalentInterviewDto, type TalentManagedDto, type TalentOfferDto, type TalentPlacementDto, type TalentStage,
} from '@barbercue/shared';
import { date, experience, rupees, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, when, word } from '../../../lib/talent';
import { AskReason, base, Box, Btn, Check, Chip, DateField, DateTimeField, Expand, Facts, Input, istPlus, istToday, istToIso, Loading, Note, PageSheet, Row, Select, Split, TopNote, Txt } from '../kit';
import { day, Empty, ErrorNote, missing, num, payOptions, Phone, professionOptions, ProfileBody, Timeline, TitleChip, wordOptions } from './Profile';
import { hiText } from '../../../lib/hi-text';

type P = { e: TalentEmployerDto };
type Save = (body: object) => Promise<boolean>;
type Run = (path: string, body?: unknown, method?: 'POST' | 'PUT') => Promise<boolean>;
const PRE_OFFER: TalentStage[] = ['UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_COMPLETED', 'SKILL_ASSESSMENT'];
const RESULTS = ['PASS', 'HOLD', 'FAIL'];

function Ask({ label, go, busy }: { label: string; go: (reason: string) => unknown; busy?: boolean }) {
  const { t } = useTalentCopy();
  return <AskReason label={label} reasonLabel={`${label}: ${t('reason')}`} backLabel={t('back')} disabled={busy} onSubmit={(r) => void go(r)} />;
}
export { Ask };

/** Candidates by stage. A phone shows one stage under the other; cards move with buttons only. */
export function Board({ e }: P) {
  const { t, hi } = useTalentCopy();
  const [vacancy, setVacancy] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const { data, error, reload } = useTalentLoad<{ items: TalentBoardCard[]; truncated: boolean }>(`employers/${e.id}/board${vacancy ? `?vacancyId=${vacancy}` : ''}`);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  const ended = data.items.filter((c) => TALENT_OUTCOMES.includes(c.stage));
  const compared = data.items.filter((c) => picked.includes(c.id));
  const card = (c: TalentBoardCard) => (
    <Box key={c.id}>
      <Pressable onPress={() => setOpen(c.id)} accessibilityRole="button" accessibilityLabel={`${t('openCandidate')}: ${c.professional.fullName}`} style={base.gap}>
        <Split><View style={base.grow}><Txt kind="strong">{c.professional.fullName}</Txt></View><Txt kind="muted">›</Txt></Split>
        <Txt kind="muted">{c.vacancyTitle} · {experience(c.professional.experienceMonths, hi)}</Txt>
        {!!c.nextInterviewAt && <Txt kind="muted">{when(c.nextInterviewAt)}</Txt>}
        {!!c.interviewRequestedAt && c.stage !== 'INTERVIEW_SCHEDULED' && <Row><Chip tone="hot" text={t('interviewRequested')} /></Row>}
      </Pressable>
      <Check label={t('compare')} checked={picked.includes(c.id)} onChange={(on) => setPicked(on ? (picked.length < 3 ? [...picked, c.id] : picked) : picked.filter((x) => x !== c.id))} />
    </Box>
  );
  return (
    <View style={base.gap}>
      <Select label={t('myVacancies')} value={vacancy} options={[{ id: '', label: t('any') }, ...(jobs ?? []).map((j) => ({ id: j.id, label: j.title }))]} onChange={(v) => { setVacancy(v); setPicked([]); }} />
      {data.truncated && <Note text={t('boardLimit')} />}
      {compared.length > 1 && <Compare cards={compared} clear={() => setPicked([])} />}
      {data.items.length === 0 ? <Empty text={`0 ${t('candidates')}`} /> : TALENT_PIPELINE.map((st) => {
        const cards = data.items.filter((c) => c.stage === st);
        return <View key={st} style={base.gap}><Txt kind="h2">{word(st, hi)} ({cards.length})</Txt>{cards.map(card)}</View>;
      })}
      {ended.length > 0 && <Expand label={`${t('ended')} (${ended.length})`}>{ended.map((c) => <View key={c.id} style={base.gap}><Row><Chip text={word(c.stage, hi)} /></Row>{card(c)}</View>)}</Expand>}
      {open && <Detail e={e} id={open} close={() => { setOpen(null); reload(); }} />}
    </View>
  );
}
function Compare({ cards, clear }: { cards: TalentBoardCard[]; clear: () => void }) {
  const { t, hi } = useTalentCopy();
  return (
    <Box>
      <Split><Txt kind="h2">{t('compare')}</Txt><Btn label={t('clear')} onPress={clear} /></Split>
      {cards.map((c) => {
        const p = c.professional;
        return (
          <Box key={c.id}>
            <Txt kind="strong">{p.fullName}</Txt>
            <Facts rows={[
              [t('stage'), word(c.stage, hi)], [t('experience'), experience(p.experienceMonths, hi)], [t('where'), p.city], [t('skills'), p.skills.map((k) => `${k.name}${k.verified ? ' ✓' : ''}`).join(', ') || '—'],
              [t('languages').split('(')[0], p.languages.join(', ') || '—'], [t('availability'), p.availability.map((a) => word(a, hi)).join(', ')], [t('salary'), p.expectedSalaryPaise ? rupees(p.expectedSalaryPaise) : '—'],
            ]} />
          </Box>
        );
      })}
    </Box>
  );
}

function Detail({ e, id, close }: P & { id: string; close: () => void }) {
  const { t, hi } = useTalentCopy();
  const { data: d, error, setData, reload } = useTalentLoad<TalentApplicationDetail>(`employers/${e.id}/applications/${id}`);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const run: Run = async (path, body, method = 'POST') => {
    setBusy(true);
    setMsg(null);
    try {
      setData(await talentSend<TalentApplicationDetail>(`employers/${e.id}/${path}`, body, method));
      return true;
    } catch (err) {
      setMsg(talentError(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const stage = async (to: TalentStage) => {
    setBusy(true);
    setMsg(null);
    try {
      await talentSend(`employers/${e.id}/applications/${id}/stage`, { stage: to });
      reload();
    } catch (err) {
      setMsg(talentError(err));
    } finally {
      setBusy(false);
    }
  };
  const st = d?.card.stage;
  const open = !!st && TALENT_OPEN_STAGES.includes(st);
  return (
    <PageSheet visible title={d?.card.professional.fullName ?? t('loading')} onClose={close}>
      {error ? <ErrorNote error={error} retry={reload} /> : !d || !st ? <Loading /> : (
        <>
          <Row><Chip tone="ok" text={word(st, hi)} /></Row>
          <ProfileBody p={d.card.professional} />
          <Txt kind="muted">{d.card.vacancyTitle}</Txt>
          {!!d.card.note && <Note text={d.card.note} />}
          <Phone phone={d.card.phone} />
          <TopNote tone="bad" text={msg} />
          <Row>{(TALENT_EMPLOYER_STAGE_NEXT[st] ?? []).map((x) => <Btn key={x} label={`→ ${word(x, hi)}`} disabled={busy} onPress={() => void stage(x)} />)}</Row>
          <Box>
            <Txt kind="h2">{t('interviews')}</Txt>
            {d.interviews.map((i) => <InterviewRow key={i.id + i.status} i={i} run={run} busy={busy} />)}
            {open && !d.interviews.some((i) => i.status === 'SCHEDULED') && <InterviewForm label={t('schedule')} busy={busy} save={(b) => run(`applications/${id}/interviews`, b)} />}
          </Box>
          <Box>
            <Txt kind="h2">{t('assessments')}</Txt>
            {d.assessments.map((a) => (
              <View key={a.id} style={base.gap}>
                <TitleChip title={a.title} chip={word(a.result ?? a.status, hi)} />
                {a.scores.map((x) => <Txt key={x.skill} kind="muted">{x.skill}: {x.score}/5</Txt>)}
                {!!a.note && <Txt kind="muted">{a.note}</Txt>}
                {a.status === 'OPEN' && <ScoreForm busy={busy} save={(b) => run(`assessments/${a.id}/result`, b)} />}
              </View>
            ))}
            {open && st !== 'INTERVIEW_SCHEDULED' && <AssessForm key={d.assessments.length} busy={busy} save={(b) => run(`applications/${id}/assessments`, b)} />}
          </Box>
          <Box>
            <Txt kind="h2">{t('offers')}</Txt>
            {d.offers.map((o) => <View key={o.id} style={base.gap}><OfferFacts o={o} />{o.status === 'SENT' && <Ask label={t('withdrawOffer')} busy={busy} go={(reason) => run(`offers/${o.id}/withdraw`, { reason })} />}</View>)}
            {PRE_OFFER.includes(st) && <OfferForm busy={busy} save={(b) => run(`applications/${id}/offers`, b)} />}
          </Box>
          {d.placement && (
            <Box>
              <Txt kind="h2">{t('joining')}</Txt>
              <PlacementFacts p={d.placement} />
              {['AWAITING_JOINING', 'JOINED'].includes(d.placement.status) && <StartForm busy={busy} save={(startDate) => void run(`applications/${id}/start`, { startDate })} />}
              {d.placement.status === 'AWAITING_JOINING' && <Ask label={t('cancelJoining')} busy={busy} go={(reason) => run(`applications/${id}/cancel-joining`, { reason })} />}
            </Box>
          )}
          <Box>
            <Txt kind="h2">{t('privateNotes')}</Txt>
            <Txt kind="muted">{t('selected')}</Txt>
            {d.notes.map((n) => <View key={n.id}><Txt>{n.body}</Txt><Txt kind="muted">{when(n.createdAt)}</Txt></View>)}
            <Input label={t('privateNotes')} value={note} multiline max={2000} onChange={setNote} />
            <Row><Btn label={t('add')} disabled={busy || !note.trim()} onPress={() => void run(`applications/${id}/notes`, { body: note }).then((ok) => { if (ok) setNote(''); })} /></Row>
          </Box>
          <Timeline rows={d.history.map((h) => `${word(h.stage, hi)} · ${when(h.at)}`)} />
        </>
      )}
    </PageSheet>
  );
}

function InterviewForm({ label, save, busy }: { label: string; save: Save; busy: boolean }) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState({ at: '', minutes: '30', mode: 'IN_PERSON', location: '', message: '' });
  const [err, setErr] = useState<string | null>(null);
  const go = () => {
    const left = missing([[t('when'), !!f.at], [t('minutes'), num(f.minutes) >= 10], [t('place'), f.location.trim().length >= 3]], hi);
    setErr(left);
    if (!left) void save({ startsAt: istToIso(f.at), durationMinutes: num(f.minutes), mode: f.mode, location: f.location, message: f.message || null });
  };
  return (
    <Expand label={label}>
      <DateTimeField label={t('when')} value={f.at} min={istToday()} onChange={(at) => setF({ ...f, at })} />
      <Input label={t('minutes')} value={f.minutes} keyboard="number-pad" onChange={(minutes) => setF({ ...f, minutes })} />
      <Select label={t('mode')} value={f.mode} options={wordOptions(['IN_PERSON', 'PHONE', 'VIDEO'], hi)} onChange={(mode) => setF({ ...f, mode })} />
      <Input label={t('place')} value={f.location} max={300} onChange={(location) => setF({ ...f, location })} />
      <Input label={t('messageToCandidate')} value={f.message} multiline max={600} onChange={(message) => setF({ ...f, message })} />
      {err && <Note tone="bad" text={err} />}
      <Btn kind="primary" label={label} disabled={busy} onPress={go} />
    </Expand>
  );
}
function InterviewRow({ i, run, busy }: { i: TalentInterviewDto; run: Run; busy: boolean }) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState({ outcome: 'COMPLETED', result: 'PASS', note: '', reason: '' });
  const done = f.outcome === 'COMPLETED';
  return (
    <View style={base.gap}>
      <Txt kind="strong">{when(i.startsAt)}</Txt>
      <Txt kind="muted">{i.durationMinutes} min · {word(i.mode, hi)} · {i.location}</Txt>
      <Row>
        <Chip text={word(i.status, hi)} />
        {i.status === 'SCHEDULED' && <Chip text={word(i.reply === 'PENDING' ? 'SENT' : i.reply, hi)} />}
        {!!i.result && <Chip text={word(i.result, hi)} />}
        {!!i.attendedConfirmedAt && <Chip tone="ok" text={t('candidateAttended')} />}
      </Row>
      {[i.replyNote, i.note, i.reason].filter(Boolean).map((x, k) => <Txt key={k} kind="muted">{x}</Txt>)}
      {i.status === 'SCHEDULED' && (
        <>
          <InterviewForm label={t('reschedule')} busy={busy} save={(b) => run(`interviews/${i.id}`, b, 'PUT')} />
          <Expand label={t('recordOutcome')}>
            <Select label={t('outcome')} value={f.outcome} options={wordOptions(['COMPLETED', 'CANCELLED', 'NO_SHOW'], hi)} onChange={(outcome) => setF({ ...f, outcome })} />
            {done ? (
              <>
                <Select label={t('result')} value={f.result} options={wordOptions(RESULTS, hi)} onChange={(result) => setF({ ...f, result })} />
                <Input label={t('privateNotes')} value={f.note} multiline max={1000} onChange={(note) => setF({ ...f, note })} />
              </>
            ) : <Input label={`${t('reason')} (${t('candidateSees')})`} value={f.reason} max={300} onChange={(reason) => setF({ ...f, reason })} />}
            <Btn kind="primary" label={t('saveChanges')} disabled={busy || (!done && !f.reason.trim())} onPress={() => void run(`interviews/${i.id}/close`, { outcome: f.outcome, result: done ? f.result : null, note: f.note || null, reason: f.reason || null })} />
          </Expand>
        </>
      )}
    </View>
  );
}
function AssessForm({ save, busy }: { save: Save; busy: boolean }) {
  const { t } = useTalentCopy();
  const [f, setF] = useState({ title: '', at: '', instructions: '' });
  return (
    <Expand label={t('addAssessment')}>
      <Input label={t('skills')} value={f.title} max={120} onChange={(title) => setF({ ...f, title })} />
      <DateTimeField label={t('when')} value={f.at} optional min={istToday()} onChange={(at) => setF({ ...f, at })} />
      <Input label={t('messageToCandidate')} value={f.instructions} multiline max={1000} onChange={(instructions) => setF({ ...f, instructions })} />
      <Btn kind="primary" label={t('add')} disabled={busy || f.title.trim().length < 3} onPress={() => void save({ title: f.title, scheduledAt: f.at ? istToIso(f.at) : null, instructions: f.instructions || null })} />
    </Expand>
  );
}
function ScoreForm({ save, busy }: { save: Save; busy: boolean }) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState({ skill: '', score: '3', result: 'PASS', note: '' });
  return (
    <View style={base.gap}>
      <Input label={t('skills')} value={f.skill} max={60} onChange={(skill) => setF({ ...f, skill })} />
      <Select label="1–5" value={f.score} options={['1', '2', '3', '4', '5'].map((x) => ({ id: x, label: x }))} onChange={(score) => setF({ ...f, score })} />
      <Select label={t('result')} value={f.result} options={wordOptions(RESULTS, hi)} onChange={(result) => setF({ ...f, result })} />
      <Input label={t('privateNotes')} value={f.note} max={1000} onChange={(note) => setF({ ...f, note })} />
      <Btn kind="primary" label={t('saveChanges')} disabled={busy || !f.skill.trim()} onPress={() => void save({ scores: [{ skill: f.skill, score: num(f.score) }], result: f.result, note: f.note || null })} />
    </View>
  );
}
function OfferForm({ save, busy }: { save: Save; busy: boolean }) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState({ pay: '', payPeriod: 'MONTH', commissionText: '', terms: '', workingHours: '', weeklyLeave: '', joiningDate: istPlus(7), replyBy: istPlus(3) });
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const go = () => {
    const left = missing([[`${t('guaranteed')} (₹)`, num(f.pay) >= 1], [t('hours'), f.workingHours.trim().length >= 2], [t('replyBy'), f.replyBy <= f.joiningDate], [`${t('terms')} (10+)`, f.terms.trim().length >= 10]], hi);
    setErr(left);
    if (!left) void save({ salaryPaise: toPaise(f.pay), payPeriod: f.payPeriod, commissionText: f.commissionText || null, terms: f.terms, workingHours: f.workingHours, weeklyLeave: f.weeklyLeave || null, joiningDate: f.joiningDate, replyBy: f.replyBy });
  };
  return (
    <Expand label={t('makeOffer')}>
      <Input label={`${t('guaranteed')} (₹)`} value={f.pay} keyboard="decimal-pad" onChange={(pay) => set({ pay })} />
      <Select label={hi ? hiText('प्रति') : 'Per'} value={f.payPeriod} options={payOptions(hi)} onChange={(payPeriod) => set({ payPeriod })} />
      <Input label={t('commission')} value={f.commissionText} max={200} onChange={(commissionText) => set({ commissionText })} />
      <Input label={t('hours')} value={f.workingHours} onChange={(workingHours) => set({ workingHours })} />
      <Input label={t('weeklyLeave')} value={f.weeklyLeave} onChange={(weeklyLeave) => set({ weeklyLeave })} />
      <DateField label={t('joining')} value={f.joiningDate} min={istToday()} onChange={(joiningDate) => set({ joiningDate })} />
      <DateField label={t('replyBy')} value={f.replyBy} min={istToday()} max={f.joiningDate} onChange={(replyBy) => set({ replyBy })} />
      <Input label={t('terms')} value={f.terms} multiline max={3000} onChange={(terms) => set({ terms })} />
      {err && <Note tone="bad" text={err} />}
      <Btn kind="primary" label={t('makeOffer')} disabled={busy} onPress={go} />
    </Expand>
  );
}
export function StartForm({ save, busy }: { save: (d: string) => void; busy: boolean }) {
  const { t } = useTalentCopy();
  const [d, setD] = useState(istToday());
  return <View style={base.gap}><DateField label={t('startDate')} value={d} max={istToday()} onChange={setD} /><Btn kind="primary" label={t('confirmStart')} disabled={busy} onPress={() => save(d)} /></View>;
}
export function OfferFacts({ o }: { o: TalentOfferDto }) {
  const { t, hi } = useTalentCopy();
  return (
    <View style={base.gap}>
      <TitleChip title={`${rupees(o.salaryPaise)} / ${payOptions(hi).find((x) => x.id === o.payPeriod)?.label.toLowerCase() ?? ''}`} chip={word(o.status, hi)} ok={o.status === 'ACCEPTED'} />
      <Txt kind="muted">{t('joining')} {date(o.joiningDate)} · {t('replyBy')} {date(o.replyBy)} · {o.workingHours}{o.weeklyLeave ? ` · ${t('weeklyLeave')}: ${o.weeklyLeave}` : ''}</Txt>
      {!!o.commissionText && <Txt kind="muted">{t('commission')}: {o.commissionText}</Txt>}
      <Txt>{o.terms}</Txt>
      {!!o.reason && <Txt kind="muted">{o.reason}</Txt>}
    </View>
  );
}
export function PlacementFacts({ p }: { p: TalentPlacementDto }) {
  const { t, hi } = useTalentCopy();
  const differ = p.employerStartDate && p.professionalStartDate && p.employerStartDate !== p.professionalStartDate;
  return (
    <View style={base.gap}>
      <TitleChip title={`${p.candidateName} · ${p.title}`} chip={word(p.status, hi)} ok={p.status === 'CONFIRMED'} />
      <Facts rows={[[t('joining'), day(p.plannedDate)], [t('employerSays'), day(p.employerStartDate)], [t('candidateSays'), day(p.professionalStartDate)], [t('replacementUntil'), p.replacementUntil && day(p.replacementUntil)]]} />
      {!!differ && <Note text={t('datesDiffer')} />}
      {!!p.reason && <Txt kind="muted">{p.reason}</Txt>}
    </View>
  );
}

interface Lists { interviews: TalentInterviewDto[]; offers: TalentOfferDto[]; placements: TalentPlacementDto[] }
export function HiringLists({ e, show }: P & { show: keyof Lists }) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<Lists>(`employers/${e.id}/hiring`);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data[show].length) return <Empty text={t('nothingYet')} />;
  const see = (applicationId: string) => <Btn label={t('openCandidate')} onPress={() => setOpen(applicationId)} />;
  return (
    <View style={base.gap}>
      <TopNote tone="bad" text={msg} />
      {show === 'interviews' && data.interviews.map((i) => (
        <Box key={i.id}><TitleChip title={i.candidateName} chip={word(i.status, hi)} /><Txt kind="muted">{i.title}</Txt><Txt kind="strong">{when(i.startsAt)}</Txt>{i.status === 'SCHEDULED' && <Txt kind="muted">{word(i.reply === 'PENDING' ? 'SENT' : i.reply, hi)}</Txt>}{see(i.applicationId)}</Box>
      ))}
      {show === 'offers' && data.offers.map((o) => <Box key={o.id}><Txt kind="h2">{o.candidateName} · {o.title}</Txt><OfferFacts o={o} />{see(o.applicationId)}</Box>)}
      {show === 'placements' && data.placements.map((p) => (
        <Box key={p.id}>
          <PlacementFacts p={p} />{see(p.applicationId)}
          {p.status === 'CONFIRMED' && !!p.replacementUntil && p.replacementUntil >= istToday() && <Ask label={t('askReplacement')} go={(reason) => talentSend(`employers/${e.id}/placements/${p.id}/replacement`, { reason }).then(reload).catch((x: unknown) => setMsg(talentError(x)))} />}
        </Box>
      ))}
      {open && <Detail e={e} id={open} close={() => { setOpen(null); reload(); }} />}
    </View>
  );
}

export function Assisted({ e }: P) {
  const { t, hi, prof } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentManagedDto[]>(`employers/${e.id}/managed`);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ profession: '', requirement: '', count: '1', city: e.city, min: '', max: '', joiningDate: '', vacancyId: '' });
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  const send = () => {
    const left = missing([[t('profession'), !!f.profession], [t('openings'), num(f.count) >= 1], [t('city'), !!f.city.trim()], [`${t('guaranteed')} ₹`, num(f.min) >= 1], [`${t('description')} (20+)`, f.requirement.trim().length >= 20]], hi);
    setMsg(left);
    if (left) return;
    setBusy(true);
    talentSend(`employers/${e.id}/managed`, { profession: f.profession, requirement: f.requirement, count: num(f.count), city: f.city, salaryMinPaise: toPaise(f.min), salaryMaxPaise: toPaise(f.max), joiningDate: f.joiningDate || null, vacancyId: f.vacancyId || null })
      .then(() => { set({ requirement: '', vacancyId: '' }); reload(); }).catch((x: unknown) => setMsg(talentError(x))).finally(() => setBusy(false));
  };
  return (
    <View style={base.gap}>
      <Note text={t('assistedIntro')} />
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : data.map((r) => (
        <Box key={r.id}>
          <TitleChip title={`${prof(r.profession)} × ${r.count}`} chip={word(r.status, hi)} />
          <Txt>{r.requirement}</Txt>
          <Txt kind="muted">{r.city} · {r.recruiterName ?? t('recruiterSoon')} · {r.filled}/{r.count} {word('CONFIRMED', hi)}</Txt>
          <Txt kind="muted">{r.feePaise ? `${t('fee')}: ${rupees(r.feePaise)}` : t('noFee')} · {r.replacementDays ? `${r.replacementDays} ${t('days')} (${word(r.replacementCost, hi)})` : t('noReplacement')}</Txt>
          <Timeline rows={r.history.filter((h) => h.to).map((h) => `${word(h.to!, hi)} · ${when(h.at)}`)} />
          {!['FULFILLED', 'REPLACEMENT', 'CANCELLED'].includes(r.status) && <Ask label={t('cancelRequest')} go={(reason) => talentSend(`employers/${e.id}/managed/${r.id}/cancel`, { reason }).then(reload).catch((x: unknown) => setMsg(talentError(x)))} />}
        </Box>
      ))}
      <Box>
        <Txt kind="h2">{t('askAssisted')}</Txt>
        <Select label={t('profession')} value={f.profession} options={professionOptions(hi)} onChange={(profession) => set({ profession })} />
        <Input label={t('openings')} value={f.count} keyboard="number-pad" onChange={(count) => set({ count })} />
        <Input label={t('city')} value={f.city} onChange={(city) => set({ city })} />
        <DateField label={t('joining')} value={f.joiningDate} optional min={istToday()} onChange={(joiningDate) => set({ joiningDate })} />
        <Input label={`${t('guaranteed')} ₹ min`} value={f.min} keyboard="decimal-pad" onChange={(min) => set({ min })} />
        <Input label="₹ max" value={f.max} keyboard="decimal-pad" onChange={(max) => set({ max })} />
        <Select label={t('myVacancies')} value={f.vacancyId} options={[{ id: '', label: '—' }, ...(jobs ?? []).filter((j) => j.status === 'ACTIVE').map((j) => ({ id: j.id, label: j.title }))]} onChange={(vacancyId) => set({ vacancyId })} />
        <Input label={t('description')} value={f.requirement} multiline max={3000} onChange={(requirement) => set({ requirement })} />
        <TopNote tone="bad" text={msg} />
        <Btn kind="primary" label={t('askAssisted')} disabled={busy || e.status !== 'APPROVED'} onPress={send} />
      </Box>
    </View>
  );
}
