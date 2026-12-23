import { useState } from 'react';
import { View } from 'react-native';
import {
  TALENT_AVAILABILITY, TALENT_EMPLOYER_STAGE_NEXT, TALENT_JOB_TYPES,
  type TalentCandidateDto, type TalentCopyKey, type TalentEmployerDto, type TalentEmployerVacancy, type TalentPage, type TalentPublicProfile, type TalentStage,
} from '@barbercue/shared';
import { date, fromPaise, list, payRange, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from '../../../lib/talent';
import { base, Box, Btn, Check, Chip, confirmAction, DateField, Expand, Input, istPlus, Loading, Note, Row, Select, Tiles, TopNote, Txt } from '../kit';
import { Empty, ErrorNote, missing, num, Pager, payOptions, Phone, ProCard, professionOptions, ProfileBody, TitleChip, wordOptions } from './Profile';
import { hiText } from '../../../lib/hi-text';

export type HireTab = 'overview' | 'post' | 'vacancies' | 'find' | 'applications' | 'shortlisted' | 'board' | 'interviews' | 'offers' | 'hires' | 'assisted' | 'instant' | 'trust' | 'plans' | 'analytics';
export type Go = (tab: HireTab, extra?: { vacancy?: string; edit?: string }) => void;
type P = { e: TalentEmployerDto };

export function Overview({ e, go }: P & { go: Go }) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<Record<string, number>>(`employers/${e.id}/overview`);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <View style={base.gap}>
      <Tiles items={[[word('ACTIVE', hi), data.active], [word('DRAFT', hi), data.drafts], [word('PENDING_REVIEW', hi), data.waitingReview], [t('applications'), data.applications], [t('shortlisted'), data.shortlisted]]} />
      <Row><Btn kind="primary" label={t('postJob')} onPress={() => go('post')} /><Btn label={t('findPros')} onPress={() => go('find')} /></Row>
    </View>
  );
}

const FLAGS = ['accommodation', 'food', 'transport', 'immediateJoining', 'urgent', 'relocationOk'] as const;
interface D {
  title: string; profession: string; jobType: string; city: string; locality: string; min: string; max: string; payPeriod: string; commissionText: string; incentiveText: string;
  years: string; skills: string; description: string; responsibilities: string; workingHours: string; workingDays: string; weeklyLeave: string; accommodation: boolean; food: boolean;
  transport: boolean; openings: string; joiningDate: string; immediateJoining: boolean; urgent: boolean; relocationOk: boolean; applyBy: string;
}
const blank = (e: TalentEmployerDto): D => ({ title: '', profession: '', jobType: 'FULL_TIME', city: e.city, locality: e.locality ?? '', min: '', max: '', payPeriod: 'MONTH', commissionText: '', incentiveText: '', years: '0', skills: '', description: '', responsibilities: '', workingHours: '', workingDays: '', weeklyLeave: '', accommodation: false, food: false, transport: false, openings: '1', joiningDate: '', immediateJoining: false, urgent: false, relocationOk: false, applyBy: istPlus(30) });
const fill = (v: TalentEmployerVacancy): D => ({
  title: v.title, profession: v.profession, jobType: v.jobType, city: v.city, locality: v.locality ?? '', min: fromPaise(v.salaryMinPaise), max: fromPaise(v.salaryMaxPaise), payPeriod: v.payPeriod,
  commissionText: v.commissionText ?? '', incentiveText: v.incentiveText ?? '', years: String(v.experienceMinMonths / 12), skills: v.skills.join(', '), description: v.description,
  responsibilities: v.responsibilities ?? '', workingHours: v.workingHours, workingDays: v.workingDays, weeklyLeave: v.weeklyLeave ?? '', accommodation: v.accommodation, food: v.food,
  transport: v.transport, openings: String(v.openings), joiningDate: v.joiningDate ?? '', immediateJoining: v.immediateJoining, urgent: v.urgent, relocationOk: v.relocationOk, applyBy: v.applyBy.slice(0, 10),
});

export function VacancyForm({ e, editId, done }: P & { editId?: string; done: () => void }) {
  const { data, error, reload } = useTalentLoad<TalentEmployerVacancy[]>(editId ? `employers/${e.id}/vacancies` : null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (editId && !data) return <Loading />;
  const v = data?.find((x) => x.id === editId);
  return <VacancyFields key={editId ?? 'new'} e={e} editId={v?.id ?? null} initial={v ? fill(v) : blank(e)} draft={!v || v.status === 'DRAFT'} done={done} />;
}
function VacancyFields({ e, editId, initial, draft, done }: P & { editId: string | null; initial: D; draft: boolean; done: () => void }) {
  const { t, hi } = useTalentCopy();
  const [d, setD] = useState(initial);
  const [saved, setSaved] = useState(editId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof D>(k: K, v: D[K]) => setD((o) => ({ ...o, [k]: v }));
  type Text = { [K in keyof D]: D[K] extends string ? K : never }[keyof D];
  const text = (k: Text, label: string, extra: Partial<React.ComponentProps<typeof Input>> = {}) => <Input key={k} label={label} value={d[k]} onChange={(v) => set(k, v)} {...extra} />;
  const save = async (publish: boolean) => {
    const left = missing([
      [t('jobTitle'), d.title.trim().length >= 4], [t('profession'), !!d.profession], [t('openings'), num(d.openings) >= 1], [t('city'), d.city.trim().length >= 2],
      [`${t('guaranteed')} (₹)`, num(d.min) >= 1], [t('hours'), d.workingHours.trim().length >= 2], [t('days'), d.workingDays.trim().length >= 2], [t('applyBy'), !!d.applyBy],
      [`${t('description')} (30+)`, d.description.trim().length >= 30],
    ], hi);
    setError(left);
    if (left || busy) return;
    setBusy(true);
    try {
      const body = {
        title: d.title, profession: d.profession, jobType: d.jobType, city: d.city, locality: d.locality || null, salaryMinPaise: toPaise(d.min), salaryMaxPaise: toPaise(d.max), payPeriod: d.payPeriod,
        commissionText: d.commissionText || null, incentiveText: d.incentiveText || null, experienceMinMonths: Math.round(num(d.years) * 12), skills: list(d.skills), description: d.description,
        responsibilities: d.responsibilities || null, workingHours: d.workingHours, workingDays: d.workingDays, weeklyLeave: d.weeklyLeave || null, accommodation: d.accommodation, food: d.food,
        transport: d.transport, openings: num(d.openings), joiningDate: d.joiningDate || null, immediateJoining: d.immediateJoining, urgent: d.urgent, relocationOk: d.relocationOk, applyBy: d.applyBy,
      };
      const v = await talentSend<TalentEmployerVacancy>(`employers/${e.id}/vacancies${saved ? `/${saved}` : ''}`, body, saved ? 'PUT' : 'POST');
      setSaved(v.id); // a failed publish after this keeps the saved draft instead of creating a second one
      if (publish) await talentSend(`employers/${e.id}/vacancies/${v.id}/action`, { action: 'PUBLISH' });
      done();
    } catch (err) {
      setError(talentError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box>
      {text('title', t('jobTitle'), { max: 120 })}
      <Select label={t('profession')} value={d.profession} options={professionOptions(hi)} onChange={(v) => set('profession', v)} />
      <Select label={t('jobType')} value={d.jobType} options={wordOptions(TALENT_JOB_TYPES, hi)} onChange={(v) => set('jobType', v)} />
      {text('openings', t('openings'), { keyboard: 'number-pad' })}
      {text('city', t('city'))}{text('locality', t('locality'))}
      <View style={base.pair}><View style={base.grow}>{text('min', `${t('guaranteed')} (₹)`, { keyboard: 'decimal-pad', placeholder: 'Min' })}</View><View style={base.grow}>{text('max', 'Max (₹)', { keyboard: 'decimal-pad' })}</View></View>
      <Select label={hi ? hiText('प्रति') : 'Per'} value={d.payPeriod} options={payOptions(hi)} onChange={(v) => set('payPeriod', v)} />
      {text('commissionText', t('commission'), { max: 200 })}{text('incentiveText', t('incentives'), { max: 200 })}
      {text('years', t('years'), { keyboard: 'decimal-pad' })}{text('skills', t('skills'), { placeholder: 'haircut, colour, keratin' })}
      {text('workingHours', t('hours'), { placeholder: '10 AM to 8 PM' })}{text('workingDays', t('days'), { placeholder: 'Tuesday to Sunday' })}{text('weeklyLeave', t('weeklyLeave'))}
      <DateField label={t('joining')} value={d.joiningDate} optional onChange={(v) => set('joiningDate', v)} />
      <DateField label={t('applyBy')} value={d.applyBy} min={istPlus(0)} onChange={(v) => set('applyBy', v)} />
      {text('description', t('description'), { multiline: true, max: 4000 })}{text('responsibilities', t('responsibilities'), { multiline: true, max: 3000 })}
      {FLAGS.map((k) => <Check key={k} label={t(k === 'immediateJoining' ? 'immediate' : k === 'relocationOk' ? 'relocation' : k)} checked={d[k]} onChange={(v) => set(k, v)} />)}
      <Txt kind="muted">{hi ? hiText('फीस माँगना, लिंग/धर्म/जाति की शर्त और भ्रामक विज्ञापन रोके जाते हैं।') : 'Adverts that ask for fees, restrict by gender, religion or caste, or mislead are blocked.'}</Txt>
      {error && <Note tone="bad" text={error} />}
      <Row><Btn label={draft ? t('saveDraft') : t('saveChanges')} disabled={busy} onPress={() => void save(false)} />{draft && <Btn kind="primary" label={t('publish')} disabled={busy || e.status !== 'APPROVED'} onPress={() => void save(true)} />}</Row>
    </Box>
  );
}

const ACTIONS: Record<string, [string, TalentCopyKey][]> = {
  DRAFT: [['PUBLISH', 'publish']], PENDING_REVIEW: [['CLOSE', 'close']], ACTIVE: [['PAUSE', 'pause'], ['CLOSE', 'close']], PAUSED: [['REOPEN', 'reopen'], ['CLOSE', 'close']],
  CLOSED: [['REOPEN', 'reopen']], EXPIRED: [['CLOSE', 'close']], REJECTED: [['PUBLISH', 'publish']],
};
export function Vacancies({ e, go }: P & { go: Go }) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty text={t('noJobsYet')} />;
  const act = (id: string, action: string) => {
    setMsg(null);
    setBusy(true);
    talentSend(`employers/${e.id}/vacancies/${id}/${action === 'DUPLICATE' ? 'duplicate' : 'action'}`, action === 'DUPLICATE' ? undefined : { action }).then(reload).catch((x: unknown) => setMsg(talentError(x))).finally(() => setBusy(false));
  };
  return (
    <View style={base.gap}>
      <TopNote tone="bad" text={msg} />
      {data.map((v) => (
        <Box key={v.id}>
          <TitleChip title={v.title} chip={word(v.status, hi)} ok={v.status === 'ACTIVE'} />
          <Txt kind="strong">{payRange(v, hi)}</Txt>
          <Txt kind="muted">{v.applications} {t('candidates')} · {v.shortlisted} {t('shortlisted')} · {t('applyBy')} {date(v.applyBy)}</Txt>
          {v.status === 'PENDING_REVIEW' && v.flags.map((f) => <Txt key={f.code} kind="muted">• {f.label}</Txt>)}
          {!!v.reviewNote && ['REJECTED', 'PAUSED'].includes(v.status) && <Note text={v.reviewNote} />}
          <Row>
            <Btn label={t('applications')} onPress={() => go('applications', { vacancy: v.id })} />
            {v.status !== 'CLOSED' && <Btn label={t('edit')} onPress={() => go('post', { edit: v.id })} />}
            {(ACTIONS[v.status] ?? []).map(([a, k]) => <Btn key={a} label={t(k)} disabled={busy} onPress={() => (a === 'CLOSE' ? confirmAction(`${t('close')}: ${v.title}?`, () => act(v.id, a), t('close'), t('back')) : act(v.id, a))} />)}
            <Btn label={t('duplicate')} disabled={busy} onPress={() => act(v.id, 'DUPLICATE')} />
          </Row>
        </Box>
      ))}
    </View>
  );
}

export function Find({ e }: P) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const { data, error, reload } = useTalentLoad<TalentPage<TalentPublicProfile>>(`employers/${e.id}/professionals?${q}`);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const active = (jobs ?? []).filter((j) => j.status === 'ACTIVE');
  const run = (page = '') => setQ(new URLSearchParams(Object.entries({ ...f, page }).filter(([, v]) => v)).toString());
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <View style={base.gap}>
      <Box>
        <Select label={t('profession')} value={f.profession ?? ''} options={[{ id: '', label: t('anyProfession') }, ...professionOptions(hi)]} onChange={(v) => set('profession', v)} />
        <Input label={t('where')} value={f.city ?? ''} max={80} onChange={(v) => set('city', v)} />
        <Input label={t('skills')} value={f.skill ?? ''} max={60} onChange={(v) => set('skill', v)} />
        <Select label={t('availability')} value={f.availability ?? ''} options={[{ id: '', label: t('any') }, ...wordOptions(TALENT_AVAILABILITY.filter((x) => x !== 'NOT_LOOKING'), hi)]} onChange={(v) => set('availability', v)} />
        <Btn kind="primary" label={t('search')} onPress={() => run()} />
      </Box>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : !data.items.length ? <Empty text={t('noPros')} /> : (
        <>
          {data.items.map((p) => (
            <ProCard key={p.id} p={p}>
              <Expand label={t('fullProfile')}><ProfileBody p={p} compact /></Expand>
              {active.length > 0 && <Invite e={e} professionalId={p.id} jobs={active} />}
            </ProCard>
          ))}
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => run(String(p))} />
        </>
      )}
    </View>
  );
}
/** Invite a professional found in search. They decide; nothing is shared until they accept. */
function Invite({ e, professionalId, jobs }: P & { professionalId: string; jobs: TalentEmployerVacancy[] }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const send = () => {
    setBusy(true);
    talentSend(`employers/${e.id}/invitations`, { professionalId, vacancyId: v }).then(() => setMsg({ ok: true, text: t('invited') })).catch((x: unknown) => setMsg({ ok: false, text: talentError(x) })).finally(() => setBusy(false));
  };
  return (
    <View style={base.gap}>
      <Select label={t('myVacancies')} value={v} options={jobs.map((j) => ({ id: j.id, label: j.title }))} onChange={(x) => { setV(x); setMsg(null); }} />
      <Btn label={t('invite')} disabled={!v || busy || msg?.ok} onPress={send} />
      {msg && <Note tone={msg.ok ? 'good' : 'bad'} text={msg.text} />}
    </View>
  );
}

const STAGE_LABEL: Partial<Record<TalentStage, TalentCopyKey>> = { UNDER_REVIEW: 'review', SHORTLISTED: 'shortlist', REJECTED: 'reject' };
export function Candidates({ e, stage, vacancyId }: P & { stage?: TalentStage; vacancyId?: string }) {
  const { t, hi } = useTalentCopy();
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = new URLSearchParams({ page: String(page), ...(stage ? { stage } : {}), ...(vacancyId ? { vacancyId } : {}) }).toString();
  const { data, error, reload } = useTalentLoad<TalentPage<TalentCandidateDto>>(`employers/${e.id}/applications?${q}`);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.items.length) return <Empty text={`0 ${t('candidates')}`} />;
  const move = (id: string, to: TalentStage) => {
    setMsg(null);
    setBusy(true);
    talentSend(`employers/${e.id}/applications/${id}/stage`, { stage: to }).then(reload).catch((z: unknown) => setMsg(talentError(z))).finally(() => setBusy(false));
  };
  return (
    <View style={base.gap}>
      <TopNote tone="bad" text={msg} />
      {data.items.map((a) => (
        <ProCard key={a.id} p={a.professional}>
          <Txt kind="muted">{a.vacancyTitle} · {date(a.createdAt)}</Txt>
          <Row><Chip tone="ok" text={word(a.stage, hi)} />{!!a.interviewRequestedAt && <Chip tone="hot" text={t('interviewRequested')} />}</Row>
          {!!a.note && <Txt>{a.note}</Txt>}
          <Phone phone={a.phone} />
          <Expand label={t('fullProfile')}><ProfileBody p={a.professional} compact /></Expand>
          <Row>{(TALENT_EMPLOYER_STAGE_NEXT[a.stage] ?? []).map((x) => <Btn key={x} kind={x === 'SHORTLISTED' ? 'primary' : 'ghost'} label={t(STAGE_LABEL[x] ?? 'review')} disabled={busy} onPress={() => move(a.id, x)} />)}</Row>
        </ProCard>
      ))}
      <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
    </View>
  );
}
