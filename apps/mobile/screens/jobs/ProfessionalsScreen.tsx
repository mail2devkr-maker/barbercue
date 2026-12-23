import { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { TALENT_AVAILABILITY, type TalentPage, type TalentPublicProfile } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { useTalentCopy, useTalentLoad } from '../../lib/talent';
import { Box, Btn, Input, Loading, Select } from '../../components/owner/kit';
import { Empty, ErrorNote, Pager, ProCard, ProfileBody, professionOptions, wordOptions } from '../../components/owner/hire/Profile';
import { Page, profileUrl, ReportForm, share } from '../../components/jobs/JobUi';
import { PublicReviews } from '../../components/jobs/PublicReviews';

export default function ProfessionalsScreen({ navigation }: NativeStackScreenProps<AccountStackParamList, 'Professionals'>) {
  const { t, hi } = useTalentCopy();
  const [f, setF] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const { data, error, reload } = useTalentLoad<TalentPage<TalentPublicProfile>>(`public/professionals?${q}`);
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const run = (page = '') => setQ(new URLSearchParams(Object.entries({ ...f, page }).filter(([, v]) => v)).toString());
  return (
    <Page topKey={q}>
      <Box>
        <Select label={t('profession')} value={f.profession ?? ''} options={[{ id: '', label: t('anyProfession') }, ...professionOptions(hi)]} onChange={(v) => set('profession', v)} />
        <Input label={t('where')} value={f.city ?? ''} max={80} onChange={(v) => set('city', v)} />
        <Input label={t('skills')} value={f.skill ?? ''} max={60} onChange={(v) => set('skill', v)} />
        <Select label={t('availability')} value={f.availability ?? ''} options={[{ id: '', label: t('any') }, ...wordOptions(TALENT_AVAILABILITY.filter((x) => x !== 'NOT_LOOKING'), hi)]} onChange={(v) => set('availability', v)} />
        <Btn kind="primary" label={t('search')} onPress={() => run()} />
      </Box>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : !data.items.length ? <Empty text={t('noPros')} /> : (
        <>
          {data.items.map((p) => <ProCard key={p.id} p={p} onOpen={() => navigation.navigate('ProfessionalDetail', { slug: p.slug })} />)}
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => run(String(p))} />
        </>
      )}
    </Page>
  );
}

export function ProfessionalDetailScreen({ route }: NativeStackScreenProps<AccountStackParamList, 'ProfessionalDetail'>) {
  const { t } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentPublicProfile>(`public/professionals/${encodeURIComponent(route.params.slug)}`);
  return (
    <Page>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          <ProfileBody p={data} />
          <PublicReviews path={`public/professionals/${data.id}/reviews`} />
          <Btn label={t('share')} onPress={() => share(data.fullName, profileUrl(data.slug))} />
          <ReportForm targetType="PROFESSIONAL" targetId={data.id} />
        </>
      )}
    </Page>
  );
}
