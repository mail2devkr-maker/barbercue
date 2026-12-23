import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { TalentCopyKey, TalentEmployerDto } from '@barbercue/shared';
import { talentSend, useTalentCopy, useTalentLoad, word } from '../../lib/talent';
import { useSalon } from '../../lib/salon-context';
import { EmptyState, Screen } from '../../components/ui';
import { base, Chip, Loading, Note, NoteHost, Split, Tabs, Txt } from '../../components/owner/kit';
import { Badges, Empty, ErrorNote } from '../../components/owner/hire/Profile';
import { Candidates, Find, Overview, Vacancies, VacancyForm, type Go, type HireTab } from '../../components/owner/hire/Vacancies';
import { Assisted, Board, HiringLists } from '../../components/owner/hire/Hiring';
import { EmployerInstant } from '../../components/owner/hire/Instant';
import { EmployerAnalytics, EmployerPlans, EmployerTrust } from '../../components/owner/hire/Trust';
import { hiText } from '../../lib/hi-text';

const TABS: { id: HireTab; key: TalentCopyKey }[] = [
  { id: 'overview', key: 'overview' }, { id: 'post', key: 'postJob' }, { id: 'vacancies', key: 'myVacancies' }, { id: 'find', key: 'findPros' }, { id: 'applications', key: 'applications' },
  { id: 'shortlisted', key: 'shortlisted' }, { id: 'board', key: 'board' }, { id: 'interviews', key: 'interviews' }, { id: 'offers', key: 'offers' }, { id: 'hires', key: 'hires' },
  { id: 'assisted', key: 'assisted' }, { id: 'instant', key: 'instantHiring' }, { id: 'trust', key: 'trustTab' }, { id: 'plans', key: 'plansTab' }, { id: 'analytics', key: 'analyticsTab' },
];

/** The website's Hire Staff page in the app, for the shop chosen in the header. */
export default function OwnerHireStaffScreen() {
  const { selectedSalonId } = useSalon();
  const { hi } = useTalentCopy();
  if (!selectedSalonId) return <Screen edges={['bottom']} contentStyle={base.page}><EmptyState title={hi ? hiText('दुकान चुनें') : 'Select a shop'} /></Screen>;
  return <Employer key={selectedSalonId} salonId={selectedSalonId} />;
}
/** Finds or creates the shop's hiring account from the details already on file. */
function Employer({ salonId }: { salonId: string }) {
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    talentSend<TalentEmployerDto>(`employers/salon/${salonId}`).then((x) => { if (alive) { setId(x.id); setError(null); } }).catch((x: unknown) => { if (alive) setError(x); });
    return () => { alive = false; };
  }, [salonId, turn]);
  if (id) return <NoteHost><Workspace id={id} /></NoteHost>;
  return <Screen edges={['bottom']} contentStyle={base.page}>{error ? <ErrorNote error={error} retry={() => setTurn((n) => n + 1)} /> : <Loading />}</Screen>;
}
function Workspace({ id }: { id: string }) {
  const { t, hi } = useTalentCopy();
  const { data: e, error, reload } = useTalentLoad<TalentEmployerDto>(`employers/${id}`);
  const [at, setAt] = useState<{ tab: HireTab; vacancy?: string; edit?: string }>({ tab: 'overview' });
  const go: Go = (tab, extra) => setAt({ tab, ...extra });
  if (error) return <Screen edges={['bottom']} contentStyle={base.page}><ErrorNote error={error} retry={reload} /></Screen>;
  if (!e) return <Screen edges={['bottom']} contentStyle={base.page}><Loading /></Screen>;
  const { tab } = at;
  return (
    <Screen scroll edges={['bottom']} contentStyle={base.page} topKey={`${tab}${at.edit ?? ''}${at.vacancy ?? ''}`}>
      <View style={base.gap}>
        <Split><View style={base.grow}><Txt kind="muted">{e.displayName} · {e.city}</Txt></View><Chip tone={e.status === 'APPROVED' ? 'ok' : 'hot'} text={word(e.status, hi)} /></Split>
        <Badges list={e.badges} />
        {e.status === 'PENDING' ? <Note text={hi ? hiText('FastQue आपके व्यवसाय की समीक्षा करेगा। तब तक आप ड्राफ़्ट बना सकते हैं।') : 'FastQue will review your business. You can prepare drafts meanwhile.'} /> : e.status !== 'APPROVED' && !!e.reviewNote && <Note text={e.reviewNote} />}
        <Tabs label={t('hireStaff')} tabs={TABS.map((x) => ({ id: x.id, label: t(x.key) }))} value={tab} onChange={(x) => go(x)} />
        {tab === 'overview' && <Overview e={e} go={go} />}
        {tab === 'post' && <VacancyForm key={at.edit ?? 'new'} e={e} editId={at.edit} done={() => go('vacancies')} />}
        {tab === 'vacancies' && <Vacancies e={e} go={go} />}
        {tab === 'find' && (e.status === 'APPROVED' ? <Find e={e} /> : <Empty text={word(e.status, hi)} />)}
        {tab === 'applications' && <Candidates key={at.vacancy ?? 'all'} e={e} vacancyId={at.vacancy} />}
        {tab === 'shortlisted' && <Candidates key="shortlisted" e={e} stage="SHORTLISTED" />}
        {tab === 'board' && <Board e={e} />}
        {tab === 'interviews' && <HiringLists key="i" e={e} show="interviews" />}
        {tab === 'offers' && <HiringLists key="o" e={e} show="offers" />}
        {tab === 'hires' && <HiringLists key="p" e={e} show="placements" />}
        {tab === 'assisted' && <Assisted e={e} />}
        {tab === 'instant' && <EmployerInstant e={e} />}
        {tab === 'trust' && <EmployerTrust e={e} />}
        {tab === 'plans' && <EmployerPlans e={e} />}
        {tab === 'analytics' && <EmployerAnalytics e={e} />}
      </View>
    </Screen>
  );
}
