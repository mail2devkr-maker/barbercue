import { useState } from 'react';
import { Linking, Share, View } from 'react-native';
import { TALENT_PRO_CHECKS, TALENT_PRO_CRITERIA, TALENT_WITHDRAWABLE, type TalentApplicationDto, type TalentCopyKey, type TalentProfileDto, type TalentVacancyCard, type TalentVisibility } from '@barbercue/shared';
import { date, list, talentError, talentGet, talentSend, useTalentCopy, useTalentLoad, word } from '../../lib/talent';
import { base, Box, Btn, Check, confirmAction, Input, istToday, Loading, Note, Row, Tiles, TopNote, Txt } from '../owner/kit';
import { QrMatrixView } from '../owner/QrMatrixView';
import { Ask } from '../owner/hire/Hiring';
import { Empty, ErrorNote, SkillChip, Timeline, TitleChip } from '../owner/hire/Profile';
import { Checks, Reviews } from '../owner/hire/Trust';
import { AvailabilityPicker } from './Availability';
import { JobCard, MonthField, profileUrl, share } from './JobUi';
import type { ProfileAct } from './MyPortfolio';
import { hiText } from '../../lib/hi-text';

type Tab = { p: TalentProfileDto; act: ProfileAct };

export function Overview({ p, act }: Tab) {
  const { t } = useTalentCopy();
  const [avail, setAvail] = useState<string[]>(p.availability);
  const [skills, setSkills] = useState(p.skills.map((k) => k.name).join(', '));
  const { data: apps } = useTalentLoad<TalentApplicationDto[]>('me/applications');
  const count = (st: string[]) => apps?.filter((a) => st.includes(a.stage)).length ?? '…';
  return (
    <View style={base.gap}>
      <Tiles items={[[t('applications'), count(['APPLIED', 'UNDER_REVIEW'])], [t('shortlisted'), count(['SHORTLISTED'])]]} />
      <Box>
        <AvailabilityPicker value={avail} onChange={setAvail} />
        <Btn kind="primary" label={t('saveChanges')} a11y={`${t('saveChanges')}: ${t('availability')}`} disabled={!avail.length} onPress={() => void act(talentSend('me/availability', { availability: avail }, 'PUT'))} />
        <Txt kind="muted">{date(p.availabilityUpdatedAt)}</Txt>
      </Box>
      <Box>
        <Input label={t('skills')} value={skills} placeholder="Haircut, Keratin, Bridal makeup" onChange={setSkills} />
        <Row>{p.skills.map((k) => <SkillChip key={k.name} skill={k} />)}</Row>
        <Btn kind="primary" label={t('saveChanges')} a11y={`${t('saveChanges')}: ${t('skills')}`} onPress={() => void act(talentSend('me/skills', { skills: list(skills) }, 'PUT'))} />
      </Box>
    </View>
  );
}

export function Applications({ openJob, find }: { openJob: (id: string) => void; find: () => void }) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentApplicationDto[]>('me/applications');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.length) return <Box><Txt kind="muted">{t('noJobs')}</Txt><Btn kind="primary" label={t('findJob')} onPress={find} /></Box>;
  const run = (job: Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    void job.then(() => { if (ok) setMsg({ ok: true, text: ok }); reload(); }).catch((e: unknown) => setMsg({ ok: false, text: talentError(e) })).finally(() => setBusy(false));
  };
  const sure = (label: string, go: () => void) => confirmAction(`${label}?`, go, t('confirm'), t('back'));
  return (
    <View style={base.gap}>
      <TopNote tone={msg?.ok ? 'good' : 'bad'} text={msg?.text} />
      {data.map((a) => {
        const open = TALENT_WITHDRAWABLE.includes(a.stage);
        return (
          <Box key={a.id}>
            <TitleChip title={a.vacancy.title} chip={word(a.stage, hi)} ok={open} />
            <Txt kind="muted">{a.vacancy.employer.displayName} · {a.vacancy.city}</Txt>
            <Timeline rows={a.history.map((h) => `${word(h.stage, hi)} · ${date(h.at)}`)} />
            <Btn label={hi ? hiText('नौकरी देखें') : 'View job'} onPress={() => openJob(a.vacancy.id)} />
            {['APPLIED', 'UNDER_REVIEW', 'SHORTLISTED'].includes(a.stage) && <Btn label={a.interviewRequestedAt ? t('interviewRequested') : t('requestInterview')} disabled={busy || !!a.interviewRequestedAt} onPress={() => run(talentSend(`me/applications/${a.id}/request-interview`))} />}
            {open && <Btn kind="danger" label={t('withdraw')} disabled={busy} onPress={() => sure(t('withdraw'), () => run(talentSend(`me/applications/${a.id}/withdraw`)))} />}
            <Btn label={t('block')} disabled={busy} onPress={() => sure(`${t('block')}: ${a.vacancy.employer.displayName}`, () => run(talentSend(`me/blocks/${a.vacancy.employer.id}`, undefined, 'PUT'), `${t('blocked')}: ${a.vacancy.employer.displayName}`))} />
          </Box>
        );
      })}
    </View>
  );
}

export function SavedJobs({ openJob }: { openJob: (id: string) => void }) {
  const { t } = useTalentCopy();
  const { data, error, reload } = useTalentLoad<TalentVacancyCard[]>('me/saved');
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  return data.length ? <View style={base.gap}>{data.map((j) => <JobCard key={j.id} job={j} onOpen={openJob} />)}</View> : <Empty text={t('noJobs')} />;
}

const NO_JOB = { employerName: '', title: '', fromMonth: '', toMonth: '', description: '', isPublic: false };
const NO_REF = { name: '', relationship: '', phone: '', consented: false };
export function WorkHistory({ p, act }: Tab) {
  const { t, hi } = useTalentCopy();
  const [h, setH] = useState(NO_JOB);
  const [r, setR] = useState(NO_REF);
  const year = Number(istToday().slice(0, 4));
  const remove = (path: string) => confirmAction(`${t('remove')}?`, () => void act(talentSend(path, undefined, 'DELETE')), t('confirm'), t('back'));
  return (
    <View style={base.gap}>
      <Box>
        <Txt kind="h2">{t('history')}</Txt>
        {p.history.map((x) => <View key={x.id} style={base.gap}><Txt kind="strong">{x.title}</Txt><Txt kind="muted">{x.employerName} · {x.fromMonth} – {x.toMonth ?? '…'} · {t('selfDeclared')}</Txt><Btn label={t('remove')} a11y={`${t('remove')}: ${x.title}`} onPress={() => remove(`me/history/${x.id}`)} /></View>)}
        <Input label={hi ? hiText('सैलून / व्यवसाय') : 'Salon / business'} value={h.employerName} max={120} onChange={(employerName) => setH({ ...h, employerName })} />
        <Input label={t('work')} value={h.title} max={100} onChange={(title) => setH({ ...h, title })} />
        <MonthField label={hi ? hiText('कब से') : 'From'} value={h.fromMonth} from={year - 60} to={year} onChange={(fromMonth) => setH({ ...h, fromMonth })} />
        <MonthField optional label={hi ? hiText('कब तक (अभी भी हैं तो खाली छोड़ें)') : 'To (leave empty if you still work there)'} value={h.toMonth} from={year - 60} to={year} onChange={(toMonth) => setH({ ...h, toMonth })} />
        <Input label={t('description')} value={h.description} multiline max={600} onChange={(description) => setH({ ...h, description })} />
        <Check label={t('showPublicly')} checked={h.isPublic} onChange={(isPublic) => setH({ ...h, isPublic })} />
        <Btn kind="primary" label={t('add')} a11y={`${t('add')}: ${t('history')}`} disabled={h.employerName.trim().length < 2 || h.title.trim().length < 2 || !h.fromMonth} onPress={() => void act(talentSend('me/history', { ...h, toMonth: h.toMonth || null })).then((ok) => { if (ok) setH(NO_JOB); })} />
      </Box>
      <Box>
        <Txt kind="h2">{t('references')}</Txt>
        <Txt kind="muted">{t('privacyNote')}</Txt>
        {p.references.map((x) => <View key={x.id} style={base.gap}><Txt kind="strong">{x.name}</Txt><Txt kind="muted">{x.relationship} · {x.phone}</Txt><Btn label={t('remove')} a11y={`${t('remove')}: ${x.name}`} onPress={() => remove(`me/references/${x.id}`)} /></View>)}
        <Input label={t('fullName')} value={r.name} onChange={(name) => setR({ ...r, name })} />
        <Input label={hi ? hiText('रिश्ता') : 'Relationship'} value={r.relationship} onChange={(relationship) => setR({ ...r, relationship })} />
        <Input label={hi ? hiText('मोबाइल') : 'Mobile'} value={r.phone} keyboard="phone-pad" onChange={(phone) => setR({ ...r, phone })} />
        <Check label={hi ? hiText('इस व्यक्ति ने मेरा रेफ़रेंस बनने की सहमति दी है') : 'This person agreed to be my reference'} checked={r.consented} onChange={(consented) => setR({ ...r, consented })} />
        <Btn kind="primary" label={t('add')} a11y={`${t('add')}: ${t('references')}`} disabled={!r.consented || r.name.trim().length < 2 || r.relationship.trim().length < 2 || !r.phone.trim()} onPress={() => void act(talentSend('me/references', r)).then((ok) => { if (ok) setR(NO_REF); })} />
      </Box>
    </View>
  );
}

export function Privacy({ p, act, publicOn, onDeleted }: Tab & { publicOn: boolean; onDeleted: () => void }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState({ visibility: p.visibility, showRates: p.showRates, showHistory: p.showHistory, featuredOptIn: p.featuredOptIn, visibleToCurrentEmployer: p.visibleToCurrentEmployer });
  const [publicConsent, setPC] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const going = v.visibility === 'PUBLIC' && p.visibility !== 'PUBLIC';
  const url = profileUrl(p.slug);
  const opts: [TalentVisibility, TalentCopyKey][] = [['PRIVATE', 'visPrivate'], ['EMPLOYERS', 'visEmployers'], ['PUBLIC', 'visPublic']];
  const fail = (e: unknown) => setError(talentError(e));
  return (
    <View style={base.gap}>
      <Box>
        <Txt kind="strong">{t('privacy')}</Txt>
        {opts.filter(([k]) => k !== 'PUBLIC' || publicOn).map(([k, label]) => <Check key={k} radio label={t(label)} checked={v.visibility === k} onChange={() => setV({ ...v, visibility: k })} />)}
        {going && <Check label={t('publicConsent')} checked={publicConsent} onChange={setPC} />}
        <Check label={t('showRates')} checked={v.showRates} onChange={(showRates) => setV({ ...v, showRates })} />
        <Check label={t('showHistory')} checked={v.showHistory} onChange={(showHistory) => setV({ ...v, showHistory })} />
        {v.visibility === 'PUBLIC' && <Check label={t('featured')} checked={v.featuredOptIn} onChange={(featuredOptIn) => setV({ ...v, featuredOptIn })} />}
        <Check label={t('currentEmployer')} checked={v.visibleToCurrentEmployer} onChange={(visibleToCurrentEmployer) => setV({ ...v, visibleToCurrentEmployer })} />
        <Txt kind="muted">{t('privacyNote')}</Txt>
        <Btn kind="primary" label={t('saveChanges')} disabled={going && !publicConsent} onPress={() => void act(talentSend('me/privacy', { ...v, publicConsent }, 'PUT'))} />
      </Box>
      {p.visibility === 'PUBLIC' && publicOn && (
        <Box>
          <Txt kind="h2">{t('share')}</Txt>
          <QrMatrixView value={url} label={t('viewPublic')} size={170} />
          <Row><Btn label={t('share')} onPress={() => share(p.fullName, url)} /><Btn label="WhatsApp" onPress={() => void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(url)}`).catch(() => undefined)} /></Row>
        </Box>
      )}
      {p.blocks.length > 0 && <Box><Txt kind="h2">{t('blocked')}</Txt>{p.blocks.map((b) => <View key={b.employerId} style={base.gap}><Txt>{b.name}</Txt><Btn label={t('unblock')} onPress={() => void act(talentSend(`me/blocks/${b.employerId}`, undefined, 'DELETE'))} /></View>)}</Box>}
      <Box>
        {error && <Note tone="bad" text={error} />}
        <Btn label={t('exportData')} onPress={() => { setError(null); void talentGet<unknown>('me/export').then((d) => Share.share({ title: 'fastque-talent-data.json', message: JSON.stringify(d, null, 2) })).catch(fail); }} />
        <Btn kind="danger" label={t('deleteProfile')} onPress={() => confirmAction(`${t('deleteProfile')}?`, () => { setError(null); void talentSend('me', undefined, 'DELETE').then(onDeleted).catch(fail); }, t('confirm'), t('back'))} />
      </Box>
    </View>
  );
}

export function MyTrust({ p }: { p: TalentProfileDto }) {
  const { t, hi } = useTalentCopy();
  const { data: appeals, reload } = useTalentLoad<{ id: string; subjectType: string; status: string; decisionNote: string | null; createdAt: string }[]>('me/appeals');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <View style={base.gap}>
      <Checks root="me" types={TALENT_PRO_CHECKS} files={p.files} skills={p.skills.map((k) => k.name.toLowerCase())} />
      <Reviews root="me" criteria={TALENT_PRO_CRITERIA} />
      {p.status === 'SUSPENDED' && <Box><Txt kind="h2">{t('restricted')}</Txt>{msg && <Note tone="bad" text={msg} />}<Ask label={t('appeal')} go={(reason) => talentSend('me/appeals', { subjectType: 'RESTRICTION', subjectId: p.id, reason }).then(reload).catch((e: unknown) => setMsg(talentError(e)))} /></Box>}
      {!!appeals?.length && <><Txt kind="h2">{t('appeals')}</Txt>{appeals.map((a) => <Note key={a.id} text={`${word(a.subjectType, hi)} · ${word(a.status, hi)} · ${date(a.createdAt)}${a.decisionNote ? ` · ${a.decisionNote}` : ''}`} />)}</>}
    </View>
  );
}
