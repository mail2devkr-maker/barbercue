import { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { TalentCopyKey, TalentFlags, TalentProfileDto } from '@barbercue/shared';
import { Share } from 'react-native';
import type { AccountStackParamList } from '../../navigation/types';
import { ApiError } from '../../lib/api';
import { experience, rupees, talentError, useTalentCopy, useTalentLoad, word } from '../../lib/talent';
import { useReloadOnFocus } from '../../lib/use-reload-on-focus';
import { Box, Btn, Facts, Loading, Note, Row, Tabs, TopNote, Txt } from '../../components/owner/kit';
import { ErrorNote, SkillChip } from '../../components/owner/hire/Profile';
import { Page } from '../../components/jobs/JobUi';
import { InstantMe } from '../../components/jobs/InstantMe';
import { MyHiring } from '../../components/jobs/MyHiring';
import { MyPortfolio, type ProfileAct } from '../../components/jobs/MyPortfolio';
import { Applications, MyTrust, Overview, Privacy, SavedJobs, WorkHistory } from '../../components/jobs/MyProfileTabs';
import { hiText } from '../../lib/hi-text';

const TABS: { id: string; key: TalentCopyKey }[] = [
  { id: 'home', key: 'overview' }, { id: 'applications', key: 'applications' }, { id: 'hiring', key: 'hiringTab' }, { id: 'instant', key: 'instantTab' }, { id: 'trust', key: 'trustTab' },
  { id: 'savedJobs', key: 'savedJobs' }, { id: 'portfolio', key: 'portfolio' }, { id: 'history', key: 'history' }, { id: 'privacy', key: 'privacy' },
];
type Props = NativeStackScreenProps<AccountStackParamList, 'JobProfile'>;

/** The job seeker's own pages, one tab at a time as on the website. */
export default function JobProfileScreen({ navigation, route }: Props) {
  const { t, hi } = useTalentCopy();
  const { data: p, error, reload, setData } = useTalentLoad<TalentProfileDto>('me');
  const { data: flags } = useTalentLoad<TalentFlags>('public/flags');
  const [visit, setVisit] = useState(0);
  useReloadOnFocus(() => { reload(); setVisit((n) => n + 1); });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const tab = TABS.find((x) => x.id === route.params?.tab)?.id ?? 'home';
  if (error instanceof ApiError && error.code === 'TALENT_PROFILE_REQUIRED') {
    return <Page><Txt kind="h1">{t('regTitle')}</Txt><Txt>{t('privacyNote')}</Txt><Btn kind="primary" label={t('registerPro')} onPress={() => navigation.navigate('JobRegister')} /></Page>;
  }
  if (error && !p) return <Page><ErrorNote error={error} retry={reload} /></Page>;
  if (!p) return <Page><Loading /></Page>;
  const act: ProfileAct = (job) => {
    setMsg(null);
    return job.then((d) => { setData(d); setMsg({ ok: true, text: hi ? hiText('✓ सेव हो गया') : '✓ Saved' }); return true; }).catch((e: unknown) => { setMsg({ ok: false, text: talentError(e) }); return false; });
  };
  const openJob = (id: string) => navigation.navigate('JobDetail', { id });
  return (
    <Page topKey={tab}>
      <Txt kind="h1">{p.fullName}</Txt>
      <Txt kind="muted">{t('profileComplete')}: {p.completion}%</Txt>
      <Row>
        <Btn label={t('edit')} onPress={() => navigation.navigate('JobRegister')} />
        <Btn label={hi ? hiText('रेज़्यूमे') : 'Résumé'} onPress={() => navigation.navigate('JobResume')} />
        {p.visibility === 'PUBLIC' && flags?.publicProfiles && <Btn label={t('viewPublic')} onPress={() => navigation.navigate('ProfessionalDetail', { slug: p.slug })} />}
      </Row>
      {p.status === 'SUSPENDED' && <Note tone="bad" text={word('SUSPENDED', hi)} />}
      <Tabs label={t('navProfile')} tabs={TABS.map((x) => ({ id: x.id, label: t(x.key) }))} value={tab} onChange={(x) => { setMsg(null); navigation.setParams({ tab: x }); }} />
      <TopNote tone={msg?.ok ? 'good' : 'bad'} text={msg?.text} />
      {tab === 'home' && <Overview p={p} act={act} />}
      {tab === 'applications' && <Applications key={visit} openJob={openJob} find={() => navigation.navigate('JobSearch')} />}
      {tab === 'hiring' && <MyHiring key={visit} openJob={openJob} />}
      {tab === 'instant' && <InstantMe key={visit} onCode={() => navigation.navigate('ShiftCode')} />}
      {tab === 'trust' && <MyTrust p={p} />}
      {tab === 'savedJobs' && <SavedJobs key={visit} openJob={openJob} />}
      {tab === 'portfolio' && <MyPortfolio p={p} act={act} />}
      {tab === 'history' && <WorkHistory p={p} act={act} />}
      {tab === 'privacy' && <Privacy p={p} act={act} publicOn={!!flags?.publicProfiles} onDeleted={() => navigation.popTo('Jobs')} />}
    </Page>
  );
}

/** The person's own résumé, to read or send as text (the website prints the same page). */
export function JobResumeScreen() {
  const { t, hi, prof } = useTalentCopy();
  const { data: p, error, reload } = useTalentLoad<TalentProfileDto>('me');
  if (error) return <Page><ErrorNote error={error} retry={reload} /></Page>;
  if (!p) return <Page><Loading /></Page>;
  const head = `${prof(p.category)} · ${[p.locality, p.city].filter(Boolean).join(', ')} · ${experience(p.experienceMonths, hi)}`;
  const contact = [p.phone, p.email].filter(Boolean).join(' · ');
  const facts: [string, string | null][] = [
    [t('availability'), p.availability.map((a) => word(a, hi)).join(', ')], [t('languages').split('(')[0].trim(), p.languages.join(', ')], [t('salary'), p.expectedSalaryPaise ? rupees(p.expectedSalaryPaise) : null], [t('notice'), String(p.noticeDays)],
  ];
  const text = [
    p.fullName, head, contact, p.bio, ...facts.filter((x) => x[1]).map(([k, v]) => `${k}: ${v}`), p.skills.length ? `${t('skills')}: ${p.skills.map((k) => k.name).join(', ')}` : null,
    ...(p.history.length ? [t('history'), ...p.history.map((h) => `${h.title}, ${h.employerName} (${h.fromMonth} – ${h.toMonth ?? '…'})`)] : []),
  ].filter(Boolean).join('\n');
  return (
    <Page>
      <Box>
        <Txt kind="h1">{p.fullName}</Txt>
        <Txt>{head}</Txt>
        <Txt kind="muted">{contact}</Txt>
        {!!p.bio && <Txt>{p.bio}</Txt>}
        <Facts rows={facts} />
        {p.skills.length > 0 && <><Txt kind="h2">{t('skills')}</Txt><Row>{p.skills.map((k) => <SkillChip key={k.name} skill={k} />)}</Row></>}
        {p.history.length > 0 && <Txt kind="h2">{t('history')}</Txt>}
        {p.history.map((h) => <Txt key={h.id}>{h.title}, {h.employerName} ({h.fromMonth} – {h.toMonth ?? '…'}){h.description ? `\n${h.description}` : ''}</Txt>)}
      </Box>
      <Btn kind="primary" label={t('share')} onPress={() => void Share.share({ message: text }).catch(() => undefined)} />
    </Page>
  );
}
