import { useState } from 'react';
import { Linking, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { TalentLandingDto } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { askHere } from '../../lib/here';
import { useTalentCopy, useTalentLoad } from '../../lib/talent';
import { base, Box, Btn, Input, Loading, Note, Row, Txt } from '../../components/owner/kit';
import { Empty, ErrorNote, ProCard } from '../../components/owner/hire/Profile';
import { JobCard, Page } from '../../components/jobs/JobUi';

type Props = NativeStackScreenProps<AccountStackParamList, 'Jobs'>;

/** FastQue Talent's first page: find a job, a professional or a shift. */
export default function JobsScreen({ navigation }: Props) {
  const { t, prof } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentLandingDto>('public/landing');
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [denied, setDenied] = useState(false);
  const search = (filters: Record<string, string>) => navigation.navigate('JobSearch', { filters });
  const open = (id: string) => navigation.navigate('JobDetail', { id });
  const near = async () => {
    const at = await askHere();
    setDenied(!at);
    if (at) search({ lat: String(at.lat), lng: String(at.lng) });
  };
  return (
    <Page>
      <Txt kind="muted">{t('brand')} · {t('tagline')}</Txt>
      <Txt kind="h1">{t('heroTitle')}</Txt>
      <Txt>{t('heroLead')}</Txt>
      <Row>
        <Btn label={`👤 ${t('navProfile')}`} onPress={() => navigation.navigate('JobProfile')} />
        <Btn label={`⚡ ${t('instantHiring')}`} onPress={() => navigation.navigate('JobProfile', { tab: 'instant' })} />
        <Btn label={t('navPros')} onPress={() => navigation.navigate('Professionals')} />
      </Row>
      <Box>
        <Input label={t('what')} value={q} max={80} onChange={setQ} />
        <Input label={t('where')} value={city} max={80} onChange={setCity} />
        <Row><Btn kind="primary" label={t('search')} onPress={() => search({ ...(q.trim() ? { q: q.trim() } : {}), ...(city.trim() ? { city: city.trim() } : {}) })} /><Btn label={`📍 ${t('nearMe')}`} onPress={() => void near()} /></Row>
        {denied && <Note text={t('locationDenied')} />}
      </Box>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          {data.featured.length > 0 && <><Txt kind="h2">{t('featuredJobs')}</Txt>{data.featured.map((j) => <JobCard key={j.id} job={j} onOpen={open} />)}</>}
          {data.urgent.length > 0 && <><Txt kind="h2">{t('urgentJobs')}</Txt>{data.urgent.map((j) => <JobCard key={j.id} job={j} onOpen={open} />)}</>}
          <Txt kind="h2">{t('recentJobs')}</Txt>
          {data.recent.length ? data.recent.map((j) => <JobCard key={j.id} job={j} onOpen={open} />) : <Empty text={t('noJobsYet')} />}
          {data.professions.length > 0 && <><Txt kind="h2">{t('popularProfessions')}</Txt><Row>{data.professions.map((p) => <Btn key={p.slug} label={`${prof(p.slug)} (${p.count})`} onPress={() => search({ profession: p.slug })} />)}</Row></>}
          {data.cities.length > 0 && <><Txt kind="h2">{t('popularCities')}</Txt><Row>{data.cities.map((c) => <Btn key={c.name} label={`${c.name} (${c.count})`} onPress={() => search({ city: c.name })} />)}</Row></>}
          {data.featuredProfessionals.length > 0 && <><Txt kind="h2">{t('featuredPros')}</Txt>{data.featuredProfessionals.map((p) => <ProCard key={p.id} p={p} onOpen={() => navigation.navigate('ProfessionalDetail', { slug: p.slug })} />)}</>}
        </>
      )}
      <Box>
        <Txt kind="h2">{t('guidance')}</Txt>
        {(['guide1', 'guide2', 'guide3'] as const).map((k) => <Txt key={k}>{t(k)}</Txt>)}
        <Btn kind="primary" label={t('registerPro')} onPress={() => navigation.navigate('JobRegister')} />
      </Box>
      <Box>
        <Txt kind="h2">{t('employerBenefits')}</Txt>
        {(['benefit1', 'benefit2', 'benefit3'] as const).map((k) => <Txt key={k}>{t(k)}</Txt>)}
        <View style={base.gap}><Btn label={`${t('hireStaff')} ↗`} onPress={() => void Linking.openURL('https://fastque.com/talent/employers').catch(() => undefined)} /></View>
      </Box>
    </Page>
  );
}
