import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  TALENT_EMPLOYER_CHECKS, TALENT_EMPLOYER_CRITERIA, type TalentFileDto,
  type TalentAnalytics, type TalentCheckDto, type TalentEmployerDto, type TalentEmployerVacancy, type TalentFeeConfig, type TalentInvoiceDto, type TalentRatingSummary, type TalentReviewable, type TalentReviewDto,
} from '@barbercue/shared';
import { date, rupees, talentError, talentSend, useTalentCopy, useTalentLoad, word } from '../../../lib/talent';
import { base, Box, Btn, Chip, confirmAction, DateField, Facts, Input, Loading, Note, Row, Select, Split, Tiles, TopNote, Txt } from '../kit';
import { Ask } from './Hiring';
import { checkLabel, Empty, ErrorNote, TitleChip } from './Profile';
import { hiText } from '../../../lib/hi-text';

type P = { e: TalentEmployerDto };
const LABEL: Record<string, [string, string]> = {
  skills: ['Skills', 'कौशल'], punctuality: ['Punctuality', 'समय पर आना'], communication: ['Communication', 'बातचीत'], conduct: ['Conduct', 'व्यवहार'], reliability: ['Reliability', 'भरोसा'],
  environment: ['Work environment', 'काम का माहौल'], paymentReliability: ['Paid on time', 'समय पर भुगतान'], descriptionAccuracy: ['Job as described', 'नौकरी वैसी ही थी'], conditions: ['Working conditions', 'काम की स्थिति'],
};
const crit = (k: string, hi: boolean) => hiText(LABEL[k]?.[hi ? 1 : 0]) ?? k;

export const EmployerTrust = ({ e }: P) => <View style={base.gap}><Checks root={`employers/${e.id}`} types={TALENT_EMPLOYER_CHECKS} /><Reviews root={`employers/${e.id}`} criteria={TALENT_EMPLOYER_CRITERIA} /></View>;

/** Checks FastQue can do for a business, or (with files and skills) for a professional. */
export function Checks({ root, types, files, skills }: { root: string; types: readonly string[]; files?: TalentFileDto[]; skills?: string[] }) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentCheckDto[]>(`${root}/checks`);
  const [type, setType] = useState<string>(types[0] ?? '');
  const [skill, setSkill] = useState(skills?.[0] ?? '');
  const [fileId, setFileId] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = (p: Promise<unknown>, ok?: () => void) => {
    setMsg(null);
    setBusy(true);
    void p.then(() => { ok?.(); reload(); }).catch((x: unknown) => setMsg(talentError(x))).finally(() => setBusy(false));
  };
  return (
    <View style={base.gap}>
      <Txt kind="h2">{t('verification')}</Txt>
      <Txt kind="muted">{t('checkNote')}</Txt>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : data.map((c) => (
        <Box key={c.id}>
          <TitleChip title={`${checkLabel(c.type, hi)}${c.skill ? `: ${c.skill}` : ''}`} chip={c.active ? t('verifiedSkill') : word(c.status === 'VERIFIED' ? 'EXPIRED' : c.status, hi)} ok={c.active} />
          {!!c.reason && <Txt kind="muted">{c.reason}</Txt>}
          {!!c.expiresAt && <Txt kind="muted">{t('validUntil')} {date(c.expiresAt)}</Txt>}
          {['REJECTED', 'REVOKED'].includes(c.status) && <Ask label={t('appeal')} busy={busy} go={(reason) => act(talentSend('me/appeals', { subjectType: 'VERIFICATION', subjectId: c.id, reason }))} />}
        </Box>
      ))}
      <Box>
        <Select label={t('askCheck')} value={type} options={types.map((x) => ({ id: x, label: checkLabel(x, hi) }))} onChange={setType} />
        {type === 'SKILL' && skills && <Select label={t('skills')} value={skill} options={skills.map((k) => ({ id: k, label: k }))} onChange={setSkill} />}
        {files && <><Select label={t('evidence')} value={fileId} options={[{ id: '', label: '—' }, ...files.map((x) => ({ id: x.id, label: `${word(x.kind, hi)}${x.caption ? `: ${x.caption}` : ''}` }))]} onChange={setFileId} /><Txt kind="muted">{t('evidenceNote')}</Txt></>}
        <Input label={hi ? hiText('FastQue के लिए जानकारी (कम से कम 5 अक्षर)') : 'Details for FastQue (at least 5 letters)'} value={note} multiline max={800} onChange={setNote} />
        <TopNote tone="bad" text={msg} />
        <Btn kind="primary" label={t('askCheck')} disabled={busy || note.trim().length < 5 || (type === 'SKILL' && !skill)} onPress={() => act(talentSend(`${root}/checks`, { type, skill: type === 'SKILL' ? skill : null, fileId: fileId || null, note }), () => setNote(''))} />
      </Box>
    </View>
  );
}

interface MyReviews { reviewable: TalentReviewable[]; written: TalentReviewDto[]; received: TalentReviewDto[]; summary: TalentRatingSummary }
export function Reviews({ root, criteria }: { root: string; criteria: readonly string[] }) {
  const { t } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<MyReviews>(`${root}/reviews`);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  const todo = data.reviewable.filter((x) => !x.reviewed);
  const act = (p: Promise<unknown>) => { setMsg(null); return p.then(reload).catch((x: unknown) => setMsg(talentError(x))); };
  const appeal = (id: string) => <Ask label={t('appeal')} go={(reason) => act(talentSend('me/appeals', { subjectType: 'REVIEW', subjectId: id, reason }))} />;
  return (
    <View style={base.gap}>
      <Txt kind="h2">{t('reviewsWord')}</Txt>
      {data.summary.count > 0 && <Txt kind="muted">{data.summary.average !== null ? `★ ${data.summary.average} · ` : ''}{data.summary.count} {t('reviewsWord')}{data.summary.average === null ? ` · ${t('fewReviews')}` : ''}</Txt>}
      <Txt kind="muted">{t('blindNote')}</Txt>
      <TopNote tone="bad" text={msg} />
      {todo.map((x) => <WriteReview key={x.engagementId} x={x} criteria={criteria} save={(b) => act(talentSend(`${root}/reviews`, b))} />)}
      {data.received.length > 0 && <Txt kind="strong">{t('aboutYou')}</Txt>}
      {data.received.map((r) => (
        <ReviewCard key={r.id} r={r}>
          {!r.response && <Reply save={(response) => void act(talentSend(`${root}/reviews/${r.id}/response`, { response }))} />}
          {appeal(r.id)}
          <Ask label={t('report')} go={(details) => act(talentSend('reports', { targetType: 'REVIEW', targetId: r.id, reason: 'HARASSMENT', details }))} />
        </ReviewCard>
      ))}
      {data.written.length > 0 && <Txt kind="strong">{t('youWrote')}</Txt>}
      {data.written.map((r) => <ReviewCard key={r.id} r={r}>{r.status === 'HIDDEN' && appeal(r.id)}</ReviewCard>)}
      {!todo.length && !data.received.length && !data.written.length && <Empty text={t('noReviewsYet')} />}
    </View>
  );
}
export function ReviewCard({ r, children }: { r: TalentReviewDto; children?: React.ReactNode }) {
  const { t, hi } = useTalentCopy();
  return (
    <Box>
      <Split><Txt kind="strong">{'★'.repeat(r.overall)}{'☆'.repeat(5 - r.overall)}</Txt><Txt kind="muted">{r.aboutName} · {date(r.createdAt)}</Txt></Split>
      <Row>{Object.entries(r.ratings).map(([k, v]) => <Chip key={k} text={`${crit(k, hi)} ${v}/5`} />)}</Row>
      {!!r.comment && <Txt>{r.comment}</Txt>}
      {!!r.response && <Note text={`${t('reply')}: ${r.response}`} />}
      {r.status !== 'PUBLISHED' && <Txt kind="muted">{r.status === 'SUBMITTED' ? `${t('blindUntil')} ${r.publishAt ? date(r.publishAt) : ''}` : word(r.status, hi)}</Txt>}
      {children}
    </Box>
  );
}
function Reply({ save }: { save: (v: string) => void }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState('');
  return <View style={base.gap}><Input label={t('reply')} value={v} max={600} onChange={setV} /><Btn label={t('reply')} disabled={v.trim().length < 2} onPress={() => save(v)} /></View>;
}
function WriteReview({ x, save, criteria }: { criteria: readonly string[]; x: TalentReviewable; save: (b: object) => Promise<unknown> }) {
  const { t, hi } = useTalentCopy();
  const [r, setR] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Box>
      <Txt kind="strong">{x.title} · {x.otherName}</Txt>
      <Txt kind="muted">{date(x.endedAt)}</Txt>
      {criteria.map((k) => (
        <View key={k} style={base.gap}>
          <Txt kind="muted">{crit(k, hi)}</Txt>
          <Row>{[1, 2, 3, 4, 5].map((n) => <Pressable key={n} hitSlop={6} onPress={() => setR({ ...r, [k]: n })} accessibilityRole="radio" accessibilityState={{ checked: r[k] === n }} accessibilityLabel={`${crit(k, hi)} ${n}`}><Chip tone={r[k] === n ? 'ok' : 'plain'} text={`${n}★`} /></Pressable>)}</Row>
        </View>
      ))}
      <Input label={t('comment')} value={comment} multiline max={1000} onChange={setComment} />
      <Btn kind="primary" label={t('submitReview')} disabled={busy || criteria.some((k) => !r[k])} onPress={() => { setBusy(true); void save({ engagement: x.engagement, engagementId: x.engagementId, ratings: r, comment: comment || null }).finally(() => setBusy(false)); }} />
    </Box>
  );
}

export function EmployerPlans({ e }: P) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<{ invoices: TalentInvoiceDto[]; fees: { active: boolean; config: TalentFeeConfig | null } }>(`employers/${e.id}/invoices`);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const [v, setV] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  const c = data.fees.config;
  const month = hi ? hiText('महीना') : 'month';
  // These requests create an invoice, so each one is asked about first.
  const ask = (label: string, path: string, body?: object) => confirmAction(`${label}?`, () => {
    setBusy(true);
    talentSend(`employers/${e.id}/${path}`, body).then(() => { setMsg({ ok: true, text: t('invoiceSent') }); reload(); }).catch((x: unknown) => setMsg({ ok: false, text: talentError(x) })).finally(() => setBusy(false));
  }, t('confirm'), t('back'));
  return (
    <View style={base.gap}>
      {!data.fees.active || !c ? <Note text={t('freeForNow')} /> : (
        <Box>
          <Txt kind="h2">{t('plans')}</Txt>
          <Facts rows={[
            [t('freePosts'), `${c.freePostsPerMonth} / ${month}`], [t('planWord'), `${rupees(c.subscriptionPaise)} / ${month} · +${c.subscriptionPosts}`], [t('featuredWord'), `${rupees(c.featuredPaise)} · ${c.featuredDays} ${t('days')}`],
            [t('placementFee'), rupees(c.placementPaise)], [t('assistedFee'), rupees(c.assistedPaise)], [t('shiftFee'), c.shiftFeeMode === 'FIXED' ? rupees(c.shiftFeePaise) : `${c.shiftFeeBps / 100}%`],
          ]} />
          {!!c.gstNote && <Txt kind="muted">{c.gstNote}</Txt>}
          <Txt kind="muted">{t('offlineFees')}</Txt>
          <Btn label={t('askPlan')} disabled={busy} onPress={() => ask(`${t('askPlan')} (${rupees(c.subscriptionPaise)} / ${month})`, 'subscription')} />
          <Select label={t('myVacancies')} value={v} options={(jobs ?? []).filter((j) => j.status === 'ACTIVE').map((j) => ({ id: j.id, label: j.title }))} onChange={setV} />
          <Btn label={t('askFeatured')} disabled={busy || !v} onPress={() => ask(`${t('askFeatured')} (${rupees(c.featuredPaise)})`, 'featured', { vacancyId: v })} />
        </Box>
      )}
      <TopNote tone={msg?.ok ? 'good' : 'bad'} text={msg?.text} />
      {!data.invoices.length && <Empty text={t('noInvoices')} />}
      {data.invoices.map((i) => (
        <Box key={i.id}>
          <TitleChip title={i.number} chip={word(`INV_${i.status}`, hi)} ok={i.status === 'PAID' || i.status === 'WAIVED'} />
          <Txt kind="muted">{i.employerName} · {word(i.source, hi)}{i.dueAt ? ` · ${t('dueOn')} ${date(i.dueAt)}` : ''}</Txt>
          {i.lines.map((l, n) => <Split key={n}><View style={base.grow}><Txt>{l.description}</Txt></View><Txt>{rupees(l.amountPaise)}</Txt></Split>)}
          {i.discountPaise > 0 && <Split><Txt>{t('discount')}</Txt><Txt>−{rupees(i.discountPaise)}</Txt></Split>}
          <Split><Txt kind="strong">{t('total')}</Txt><Txt kind="strong">{rupees(i.totalPaise)}</Txt></Split>
          <Txt kind="muted">{t('received')} {rupees(i.paidPaise)} · {t('balance')} {rupees(i.balancePaise)}{i.reason ? ` · ${i.reason}` : ''}</Txt>
          {i.payments.map((p) => <Txt key={p.id} kind="muted">{date(p.receivedOn)} · {rupees(p.amountPaise)} · {word(p.method, hi)}{p.reference ? ` · ${p.reference}` : ''}</Txt>)}
        </Box>
      ))}
    </View>
  );
}

const KPI: [string, string, string][] = [
  ['vacancies', 'Jobs posted', 'नौकरियाँ डालीं'], ['applications', 'Applications', 'आवेदन'], ['interviews', 'Interviews', 'इंटरव्यू'], ['offers', 'Offers', 'ऑफ़र'], ['offersAccepted', 'Offers accepted', 'स्वीकार ऑफ़र'],
  ['placements', 'Confirmed hires', 'पक्की भर्ती'], ['shifts', 'Shifts posted', 'शिफ्ट डालीं'], ['shiftsBooked', 'Shifts booked', 'शिफ्ट बुक हुईं'], ['shiftsCompleted', 'Shifts completed', 'पूरी शिफ्ट'], ['shiftNoShows', 'No-shows', 'नहीं आए'],
];
export function EmployerAnalytics({ e }: P) {
  const { t, hi } = useTalentCopy();
  const [r, setR] = useState({ from: '', to: '' });
  const q = new URLSearchParams(Object.entries(r).filter(([, v]) => v)).toString();
  const { data, error, reload } = useTalentLoad<TalentAnalytics>(`employers/${e.id}/analytics${q ? `?${q}` : ''}`);
  return (
    <View style={base.gap}>
      <View style={base.pair}><View style={base.grow}><DateField label={t('from')} value={r.from} optional max={r.to} onChange={(from) => setR({ ...r, from })} /></View><View style={base.grow}><DateField label={t('to')} value={r.to} optional min={r.from} onChange={(to) => setR({ ...r, to })} /></View></View>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          <Txt kind="muted">{date(data.range.from)} – {date(data.range.to)}</Txt>
          <Tiles items={[...KPI.map(([k, en, hin]): [string, number] => [hi ? hiText(hin) : en, data.counts[k] ?? 0]), ...(data.counts.tempSpendPaise !== undefined ? [[hi ? hiText('शिफ्ट का भुगतान (मिला)') : 'Shift pay confirmed received', rupees(data.counts.tempSpendPaise)] as [string, string]] : [])]} />
          <Tiles items={[...Object.entries(data.rates).map(([k, v]): [string, string] => [k.replace(/([A-Z])/g, ' $1').toLowerCase(), v === null ? '—' : `${v}%`]), [hi ? hiText('भर्ती में औसत दिन') : 'median days to hire', data.medianDaysToHire ?? '—']]} />
        </>
      )}
    </View>
  );
}
