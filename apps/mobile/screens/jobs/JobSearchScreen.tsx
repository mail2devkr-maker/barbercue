import { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { TALENT_JOB_TYPES, type TalentPage, type TalentVacancyCard } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { askHere } from '../../lib/here';
import { toPaise, useTalentCopy, useTalentLoad } from '../../lib/talent';
import { Box, Btn, Check, Expand, Input, Loading, Note, Row, Select, Txt } from '../../components/owner/kit';
import { Empty, ErrorNote, num, Pager, professionOptions, wordOptions } from '../../components/owner/hire/Profile';
import { JobCard, Page } from '../../components/jobs/JobUi';

const TOGGLES = ['accommodation', 'food', 'immediate', 'verified', 'relocation', 'urgent'] as const;
const PLAIN = ['q', 'city', 'page'];
type Filters = Record<string, string>;
const toQuery = (f: Filters) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
type Props = NativeStackScreenProps<AccountStackParamList, 'JobSearch'>;

export default function JobSearchScreen({ route, navigation }: Props) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState<Filters>(route.params?.filters ?? {});
  const [query, setQuery] = useState(() => toQuery(f));
  const [denied, setDenied] = useState(false);
  const { data, error, reload } = useTalentLoad<TalentPage<TalentVacancyCard>>(`public/jobs?${query}`);
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const go = (next: Filters) => { setF(next); setQuery(toQuery(next)); };
  const near = async () => {
    const at = await askHere();
    setDenied(!at);
    if (at) go({ ...f, lat: String(at.lat), lng: String(at.lng), page: '' });
  };
  const any = { id: '', label: t('any') };
  return (
    <Page topKey={query}>
      <Box>
        <Input label={t('what')} value={f.q ?? ''} max={80} onChange={(v) => set('q', v)} />
        <Input label={t('where')} value={f.city ?? ''} max={80} onChange={(v) => set('city', v)} />
        <Expand label={t('filters')} startOpen={Object.keys(route.params?.filters ?? {}).some((k) => !PLAIN.includes(k) && k !== 'lat' && k !== 'lng')}>
          <Select label={t('profession')} value={f.profession ?? ''} options={[{ id: '', label: t('anyProfession') }, ...professionOptions(hi)]} onChange={(v) => set('profession', v)} />
          <Select label={t('jobType')} value={f.jobType ?? ''} options={[any, ...wordOptions(TALENT_JOB_TYPES, hi)]} onChange={(v) => set('jobType', v)} />
          <Input label={t('minPay')} keyboard="number-pad" value={f.minPaise ? String(num(f.minPaise) / 100) : ''} onChange={(v) => set('minPaise', num(v) ? String(toPaise(v)) : '')} />
          <Input label={`${t('years')} ≤`} keyboard="number-pad" value={f.maxExperienceMonths ? String(num(f.maxExperienceMonths) / 12) : ''} onChange={(v) => set('maxExperienceMonths', v.trim() ? String(Math.round(num(v) * 12)) : '')} />
          <Input label={t('skills')} value={f.skill ?? ''} onChange={(v) => set('skill', v)} />
          <Input label={t('hours')} value={f.hours ?? ''} onChange={(v) => set('hours', v)} />
          <Select label={t('posted')} value={f.postedDays ?? ''} options={[any, ...['1', '7', '30'].map((d) => ({ id: d, label: `${d} ${t('days')}` }))]} onChange={(v) => set('postedDays', v)} />
          {!!f.lat && <Select label="km" value={f.km ?? '25'} options={['5', '10', '25', '50', '100'].map((k) => ({ id: k, label: k }))} onChange={(v) => set('km', v)} />}
          {TOGGLES.map((k) => <Check key={k} label={t(k)} checked={f[k] === 'true'} onChange={(on) => set(k, on ? 'true' : '')} />)}
        </Expand>
        <Row>
          <Btn kind="primary" label={t('search')} onPress={() => go({ ...f, page: '' })} />
          <Btn label={`📍 ${t('nearMe')}`} onPress={() => void near()} />
          {!!query && <Btn label={t('clear')} onPress={() => go({})} />}
        </Row>
        {denied && <Note text={t('locationDenied')} />}
      </Box>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : !data.items.length ? <Empty text={query ? t('noJobs') : t('noJobsYet')} /> : (
        <>
          <Txt kind="muted">{data.total} {t('jobs')}</Txt>
          {data.items.map((j) => <JobCard key={j.id} job={j} onOpen={(id) => navigation.navigate('JobDetail', { id })} />)}
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => go({ ...f, page: String(p) })} />
        </>
      )}
    </Page>
  );
}
