import { useState, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { isAdult, TALENT_EMPLOYMENT_STATUS, TALENT_JOB_TYPES, type TalentCopyKey, type TalentProfileDto } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { ApiError } from '../../lib/api';
import { fromPaise, list, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from '../../lib/talent';
import { Box, Btn, Check, Input, istToday, Loading, Note, Row, Select, Txt } from '../../components/owner/kit';
import { ErrorNote, num, professionOptions, wordOptions } from '../../components/owner/hire/Profile';
import { MonthField, Page } from '../../components/jobs/JobUi';
import { AvailabilityPicker, Picks } from '../../components/jobs/Availability';
import { FieldInvites } from '../../components/jobs/FieldInvites';

const EMPTY = {
  fullName: '', dateOfBirth: '', email: '', city: '', locality: '', languages: '', preferred: '', category: '', specializations: '', years: '0', employmentStatus: 'EMPLOYED', salary: '', hourly: '', daily: '',
  jobTypes: [] as string[], availability: [] as string[], noticeDays: '0', relocate: false, needsAccommodation: false, workingHours: '', bio: '', consent: false,
};
type Draft = typeof EMPTY;
type TextKey = { [K in keyof Draft]: Draft[K] extends string ? K : never }[keyof Draft];
const yearsOf = (months: number) => String(Math.round(months / 1.2) / 10);
const fromProfile = (p: TalentProfileDto): Draft => ({
  fullName: p.fullName, dateOfBirth: p.dateOfBirth.slice(0, 10), email: p.email ?? '', city: p.city, locality: p.locality ?? '', languages: p.languages.join(', '), preferred: p.preferredLocations.join(', '), category: p.category,
  specializations: p.specializations.join(', '), years: yearsOf(p.experienceMonths), employmentStatus: p.employmentStatus, salary: fromPaise(p.expectedSalaryPaise), hourly: fromPaise(p.hourlyRatePaise), daily: fromPaise(p.dailyRatePaise),
  jobTypes: p.jobTypes, availability: p.availability, noticeDays: String(p.noticeDays), relocate: p.relocate, needsAccommodation: p.needsAccommodation, workingHours: p.workingHours ?? '', bio: p.bio ?? '', consent: true,
});
const toBody = (d: Draft) => ({
  fullName: d.fullName.trim(), dateOfBirth: d.dateOfBirth, email: d.email.trim() || null, city: d.city.trim(), locality: d.locality.trim() || null, languages: list(d.languages), preferredLocations: list(d.preferred), category: d.category, specializations: list(d.specializations),
  experienceMonths: Math.round(num(d.years) * 12), employmentStatus: d.employmentStatus, expectedSalaryPaise: toPaise(d.salary), hourlyRatePaise: toPaise(d.hourly), dailyRatePaise: toPaise(d.daily), jobTypes: d.jobTypes, availability: d.availability,
  noticeDays: Math.round(num(d.noticeDays)), relocate: d.relocate, needsAccommodation: d.needsAccommodation, workingHours: d.workingHours.trim() || null, bio: d.bio.trim() || null, consent: d.consent,
});
type Props = NativeStackScreenProps<AccountStackParamList, 'JobRegister'>;

export default function JobRegisterScreen(props: Props) {
  const { data, error, reload } = useTalentLoad<TalentProfileDto>('me');
  const isNew = error instanceof ApiError && error.code === 'TALENT_PROFILE_REQUIRED';
  if (error && !isNew) return <Page><ErrorNote error={error} retry={reload} /></Page>;
  if (!data && !isNew) return <Page><Loading /></Page>;
  return <Steps {...props} profile={data} />;
}

function Steps({ navigation, route, profile }: Props & { profile: TalentProfileDto | null }) {
  const { t, hi } = useTalentCopy();
  const [d, setD] = useState<Draft>(() => (profile ? fromProfile(profile) : EMPTY));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setD((o) => ({ ...o, ...p }));
  // Details a field executive entered, once the person accepted them. They still check every field.
  const prefill = (x: Record<string, unknown>) => setD((o) => ({
    ...o, fullName: String(x.fullName ?? o.fullName), city: String(x.city ?? o.city), category: String(x.category ?? o.category), years: x.experienceMonths ? yearsOf(Number(x.experienceMonths)) : o.years,
    specializations: Array.isArray(x.skills) ? x.skills.join(', ') : o.specializations,
  }));
  const text = (k: TextKey, label: TalentCopyKey, extra: Partial<React.ComponentProps<typeof Input>> = {}) => <Input key={k} label={t(label)} value={d[k]} onChange={(v) => set({ [k]: v })} {...extra} />;
  const n = { keyboard: 'decimal-pad' } as const;
  const year = Number(istToday().slice(0, 4));
  const steps: { title: TalentCopyKey; ok: boolean; body: ReactNode }[] = [
    {
      title: 'about', ok: d.fullName.trim().length > 1 && isAdult(d.dateOfBirth) && d.city.trim().length > 1,
      body: (
        <>
          {text('fullName', 'fullName', { max: 100 })}
          <MonthField withDay label={t('dob')} value={d.dateOfBirth} from={year - 80} to={year - 18} onChange={(dateOfBirth) => set({ dateOfBirth })} />
          <Txt kind="muted">{t('dobNote')}</Txt>
          {text('city', 'city', { max: 80 })}{text('locality', 'locality', { max: 120 })}{text('languages', 'languages')}{text('email', 'email', { keyboard: 'email-address' })}{text('preferred', 'preferred')}
        </>
      ),
    },
    {
      title: 'work', ok: !!d.category,
      body: (
        <>
          <Select label={t('profession')} value={d.category} options={professionOptions(hi)} onChange={(category) => set({ category })} />
          {text('specializations', 'specializations')}{text('years', 'years', n)}
          <Select label={t('status')} value={d.employmentStatus} options={wordOptions(TALENT_EMPLOYMENT_STATUS, hi)} onChange={(employmentStatus) => set({ employmentStatus })} />
          {text('bio', 'bio', { multiline: true, max: 1200 })}
        </>
      ),
    },
    {
      title: 'prefs', ok: d.availability.length > 0,
      body: (
        <>
          <AvailabilityPicker value={d.availability} onChange={(availability) => set({ availability })} />
          <Picks label={t('jobType')} options={wordOptions(TALENT_JOB_TYPES, hi)} value={d.jobTypes} onToggle={(x) => set({ jobTypes: d.jobTypes.includes(x) ? d.jobTypes.filter((y) => y !== x) : [...d.jobTypes, x] })} />
          {text('salary', 'salary', n)}{text('daily', 'daily', n)}{text('hourly', 'hourly', n)}{text('noticeDays', 'notice', n)}{text('workingHours', 'workHours', { max: 120 })}
          <Check label={t('relocate')} checked={d.relocate} onChange={(relocate) => set({ relocate })} />
          <Check label={t('needStay')} checked={d.needsAccommodation} onChange={(needsAccommodation) => set({ needsAccommodation })} />
        </>
      ),
    },
    { title: 'consentStep', ok: d.consent, body: <><Note text={t('privacyNote')} /><Check label={t('consent')} checked={d.consent} onChange={(consent) => set({ consent })} /></> },
  ];
  const now = steps[step];
  const last = step === steps.length - 1;
  const next = () => {
    setError(null);
    if (!last) { setStep(step + 1); return; }
    setBusy(true);
    talentSend('me', toBody(d), 'PUT').then(() => {
      if (route.params?.nextJobId) navigation.popTo('JobDetail', { id: route.params.nextJobId });
      else navigation.popTo('JobProfile');
    }).catch((e: unknown) => setError(talentError(e))).finally(() => setBusy(false));
  };
  return (
    <Page topKey={String(step)}>
      <Txt kind="h1">{profile ? t('edit') : t('regTitle')}</Txt>
      <Txt kind="muted">{t('step')} {step + 1} {t('of')} {steps.length} · {t(now.title)}</Txt>
      {!profile && <FieldInvites onPrefill={prefill} />}
      <Box>
        {now.body}
        {step === 0 && !!d.dateOfBirth && !isAdult(d.dateOfBirth) && <Note tone="bad" text="18+" />}
        {error && <Note tone="bad" text={error} />}
        <Row>
          {step > 0 && <Btn label={t('back')} onPress={() => setStep(step - 1)} />}
          <Btn kind="primary" label={last ? (profile ? t('saveChanges') : t('finish')) : t('next')} disabled={busy || !now.ok} onPress={next} />
        </Row>
      </Box>
    </Page>
  );
}
