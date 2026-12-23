import { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { TalentStage, TalentVacancyDto } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { ApiError } from '../../lib/api';
import { date, experience, payRange, talentError, talentSend, useTalentCopy, useTalentLoad, word } from '../../lib/talent';
import { useReloadOnFocus } from '../../lib/use-reload-on-focus';
import { Box, Btn, Check, Chip, Facts, Input, Loading, Note, Row, TopNote, Txt } from '../../components/owner/kit';
import { Badges, ErrorNote } from '../../components/owner/hire/Profile';
import { jobUrl, Page, ReportForm, share } from '../../components/jobs/JobUi';
import { PublicReviews } from '../../components/jobs/PublicReviews';

interface JobState { hasProfile: boolean; saved: boolean; application: { id: string; stage: TalentStage } | null }
type Props = NativeStackScreenProps<AccountStackParamList, 'JobDetail'>;

export default function JobDetailScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const { t, hi, prof } = useTalentCopy();
  const { data: job, error, reload } = useTalentLoad<TalentVacancyDto>(`public/jobs/${id}`);
  const { data: me, error: meError, setData: setMe, reload: reloadMe } = useTalentLoad<JobState>(`me/jobs/${id}`);
  useReloadOnFocus(reloadMe);
  const [note, setNote] = useState('');
  const [sharePhone, setSharePhone] = useState(false);
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <Page><ErrorNote error={error} retry={reload} /><Btn label={t('jobs')} onPress={() => navigation.navigate('JobSearch')} /></Page>;
  if (!job) return <Page><Loading /></Page>;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TALENT_CURRENT_EMPLOYER') setOwn(true);
      else setMsg(talentError(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = () => run(async () => { setMe(await talentSend<JobState>(`jobs/${id}/apply`, { note, sharePhone, confirmCurrentEmployer: own })); setOwn(false); });
  const applied = !!me?.application && me.application.stage !== 'WITHDRAWN';
  return (
    <Page>
      <Txt kind="muted">{prof(job.profession)}</Txt>
      <Txt kind="h1">{job.title}</Txt>
      <Txt>{job.employer.displayName} · {[job.locality, job.city].filter(Boolean).join(', ')}</Txt>
      <Row>
        {job.urgent && <Chip tone="hot" text={t('urgent')} />}
        {job.employer.verified && <Chip tone="ok" text={`✓ ${t('verified')}`} />}
        {job.accommodation && <Chip text={t('accommodation')} />}
        {job.food && <Chip text={t('food')} />}
        {job.transport && <Chip text={t('transport')} />}
      </Row>
      <Badges list={job.employer.badges} />
      <Box>
        <Txt kind="muted">{t('guaranteed')}</Txt>
        <Txt kind="big">{payRange(job, hi)}</Txt>
        {!!job.commissionText && <Txt>{t('commission')}: {job.commissionText}</Txt>}
        {!!job.incentiveText && <Txt>{t('incentives')}: {job.incentiveText}</Txt>}
      </Box>
      <Box>
        <Facts rows={[
          [t('jobType'), word(job.jobType, hi)], [t('experience'), `${experience(job.experienceMinMonths, hi)}${job.experienceMinMonths ? '+' : ''}`], [t('hours'), job.workingHours], [t('days'), job.workingDays],
          [t('weeklyLeave'), job.weeklyLeave], [t('openings'), String(job.openings)], [t('joining'), job.immediateJoining ? t('immediate') : job.joiningDate && date(job.joiningDate)], [t('posted'), job.postedAt && date(job.postedAt)], [t('applyBy'), date(job.applyBy)],
        ]} />
      </Box>
      <Txt kind="h2">{t('description')}</Txt>
      <Txt>{job.description}</Txt>
      {!!job.responsibilities && <><Txt kind="h2">{t('responsibilities')}</Txt><Txt>{job.responsibilities}</Txt></>}
      {job.skills.length > 0 && <><Txt kind="h2">{t('skills')}</Txt><Row>{job.skills.map((x) => <Chip key={x} text={x} />)}</Row></>}
      <Box>
        {meError && !me ? <ErrorNote error={meError} retry={reloadMe} /> : !me ? <Loading />
          : !me.hasProfile ? <><Txt kind="muted">{t('needProfile')}</Txt><Btn kind="primary" label={t('registerPro')} onPress={() => navigation.navigate('JobRegister', { nextJobId: id })} /></>
          : applied ? <><Note tone="good" text={`✓ ${t('applied')} · ${word(me.application!.stage, hi)}`} /><Btn label={t('applications')} onPress={() => navigation.navigate('JobProfile', { tab: 'applications' })} /></>
          : (
            <>
              <Input label={t('note')} value={note} multiline max={800} onChange={setNote} />
              <Check label={t('sharePhone')} checked={sharePhone} onChange={setSharePhone} />
              {own && <Note tone="bad" text={t('yourEmployer')} />}
              <Btn kind={own ? 'danger' : 'primary'} label={own ? t('confirmApply') : t('apply')} disabled={busy} onPress={() => void apply()} />
            </>
          )}
        <TopNote tone="bad" text={msg} />
        <Row>
          {me?.hasProfile && <Btn label={me.saved ? `♥ ${t('saved')}` : `♡ ${t('save')}`} disabled={busy} onPress={() => void run(async () => { await talentSend(`me/saved/${id}`, undefined, me.saved ? 'DELETE' : 'PUT'); setMe({ ...me, saved: !me.saved }); })} />}
          <Btn label={t('share')} onPress={() => share(job.title, jobUrl(id))} />
        </Row>
        <ReportForm targetType="VACANCY" targetId={id} />
      </Box>
      <PublicReviews path={`public/employers/${job.employer.id}/reviews`} />
    </Page>
  );
}
