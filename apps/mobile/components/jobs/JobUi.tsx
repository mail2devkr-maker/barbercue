import { useState, type ReactNode } from 'react';
import { Share, View } from 'react-native';
import type { TalentVacancyCard } from '@barbercue/shared';
import { date, experience, payRange, talentError, talentSend, useTalentCopy, word } from '../../lib/talent';
import { Screen } from '../ui';
import { base, Box, Btn, Chip, Input, MONTHS, Note, NoteHost, Row, Select, Txt } from '../owner/kit';
import { wordOptions } from '../owner/hire/Profile';
import { hiText } from '../../lib/hi-text';

export const jobUrl = (id: string) => `https://fastque.com/talent/jobs/${id}`;
export const profileUrl = (slug: string) => `https://fastque.com/talent/professionals/${slug}`;
export const share = (title: string, url: string) => void Share.share({ message: `${title}\n${url}` }).catch(() => undefined);

/** Every job and home-service page: scrolls, avoids the keyboard and keeps the result of an action in view. */
export function Page({ children, topKey, footer }: { children: ReactNode; topKey?: string; footer?: ReactNode }) {
  return <NoteHost><Screen scroll edges={['bottom']} contentStyle={base.page} topKey={topKey}><View style={base.gap}>{children}</View></Screen>{footer}</NoteHost>;
}

export function JobCard({ job, onOpen }: { job: TalentVacancyCard; onOpen: (id: string) => void }) {
  const { t, hi, prof } = useTalentCopy();
  return (
    <Box>
      <Txt kind="muted">{prof(job.profession)}</Txt>
      <Txt kind="h2">{job.title}</Txt>
      <Txt kind="muted">{job.employer.displayName} · {[job.locality, job.city].filter(Boolean).join(', ')}{job.distanceKm !== null ? ` · ${job.distanceKm} ${t('away')}` : ''}</Txt>
      <Txt kind="strong">{payRange(job, hi)}</Txt>
      <Row>
        {job.featured && <Chip tone="hot" text={`★ ${t('featuredLabel')}`} />}
        {job.urgent && <Chip tone="hot" text={t('urgent')} />}
        {job.employer.verified && <Chip tone="ok" text={`✓ ${t('verified')}`} />}
        <Chip text={word(job.jobType, hi)} />
        <Chip text={`${experience(job.experienceMinMonths, hi)}${job.experienceMinMonths ? '+' : ''}`} />
        {job.accommodation && <Chip text={t('accommodation')} />}
        {job.food && <Chip text={t('food')} />}
        {job.immediateJoining && <Chip text={t('immediate')} />}
      </Row>
      <Txt kind="muted">{t('applyBy')} {date(job.applyBy)}</Txt>
      <Btn label={hi ? hiText('नौकरी देखें') : 'View job'} a11y={`${hi ? hiText('नौकरी देखें') : 'View job'}: ${job.title}`} onPress={() => onOpen(job.id)} />
    </Box>
  );
}

const REASONS = ['FAKE_EMPLOYER', 'FAKE_JOB', 'IMPERSONATION', 'MISLEADING_PAY', 'NON_PAYMENT', 'UNSAFE_WORK', 'HARASSMENT', 'DISCRIMINATION', 'UNAUTHORIZED_PROFILE', 'OTHER'];
export function ReportForm({ targetType, targetId }: { targetType: 'VACANCY' | 'PROFESSIONAL'; targetId: string }) {
  const { t, hi } = useTalentCopy();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(targetType === 'PROFESSIONAL' ? 'IMPERSONATION' : 'FAKE_JOB');
  const [details, setDetails] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open) return <Btn label={t('report')} onPress={() => setOpen(true)} />;
  const send = () => {
    setBusy(true);
    talentSend('reports', { targetType, targetId, reason, details })
      .then(() => setMsg({ ok: true, text: hi ? hiText('✓ शिकायत भेज दी गई') : '✓ Report sent' }))
      .catch((e: unknown) => setMsg({ ok: false, text: talentError(e) }))
      .finally(() => setBusy(false));
  };
  return (
    <Box>
      <Select label={t('report')} value={reason} options={wordOptions(REASONS, hi)} onChange={setReason} />
      <Input label={t('description')} value={details} multiline max={1000} onChange={setDetails} />
      {msg && <Note tone={msg.ok ? 'good' : 'bad'} text={msg.text} />}
      <Row><Btn kind="primary" label={t('report')} disabled={busy || msg?.ok} onPress={send} /><Btn label={t('back')} onPress={() => setOpen(false)} /></Row>
    </Box>
  );
}

const two = (n: number) => String(n).padStart(2, '0');
const range = (from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => (to >= from ? from + i : from - i));
/** "YYYY-MM" (or "YYYY-MM-DD" with `withDay`), chosen from lists: a birth year is too far to reach month by month. */
export function MonthField({ label, value, onChange, withDay, from, to, optional }: { label: string; value: string; onChange: (v: string) => void; withDay?: boolean; from: number; to: number; optional?: boolean }) {
  const { hi } = useTalentCopy();
  // Kept here until every part is chosen, so the page only ever sees a full date or "".
  const [p, setP] = useState(() => ({ y: value.slice(0, 4), m: value.slice(5, 7), d: value.slice(8, 10) }));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (value || (p.y && p.m && (!withDay || p.d))) setP({ y: value.slice(0, 4), m: value.slice(5, 7), d: value.slice(8, 10) });
  }
  const set = (patch: Partial<typeof p>) => {
    const n = { ...p, ...patch };
    const last = n.y && n.m ? new Date(Date.UTC(Number(n.y), Number(n.m), 0)).getUTCDate() : 31;
    if (n.d && Number(n.d) > last) n.d = two(last);
    setP(n);
    const full = n.y && n.m && (!withDay || n.d) ? `${n.y}-${n.m}${withDay ? `-${n.d}` : ''}` : '';
    setSeen(full);
    onChange(full);
  };
  const w = (en: string, hindi: string) => (hi ? hiText(hindi) : en);
  return (
    <View style={base.gap}>
      <Txt kind="strong">{label}</Txt>
      <View style={base.pair}>
        {withDay && <View style={base.grow}><Select label={w('Day', 'दिन')} value={p.d} placeholder="—" options={range(1, 31).map((n) => ({ id: two(n), label: String(n) }))} onChange={(d) => set({ d })} /></View>}
        <View style={base.grow}><Select label={w('Month', 'महीना')} value={p.m} placeholder="—" options={MONTHS.map((m, i) => ({ id: two(i + 1), label: m }))} onChange={(m) => set({ m })} /></View>
        <View style={base.grow}><Select label={w('Year', 'साल')} value={p.y} placeholder="—" options={range(to, from).map((n) => ({ id: String(n), label: String(n) }))} onChange={(y) => set({ y })} /></View>
      </View>
      {optional && !!value && <Btn label={w('Clear', 'हटाएँ')} onPress={() => { setP({ y: '', m: '', d: '' }); setSeen(''); onChange(''); }} />}
    </View>
  );
}
