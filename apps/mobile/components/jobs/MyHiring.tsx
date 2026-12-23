import { useState } from 'react';
import { View } from 'react-native';
import type { TalentMyHiring } from '@barbercue/shared';
import { ApiError } from '../../lib/api';
import { talentError, talentSend, useTalentCopy, useTalentLoad, when, word } from '../../lib/talent';
import { base, Box, Btn, Check, Chip, confirmAction, Expand, Loading, Note, Row, TopNote, Txt } from '../owner/kit';
import { Ask, OfferFacts, PlacementFacts, StartForm } from '../owner/hire/Hiring';
import { Empty, ErrorNote, TitleChip } from '../owner/hire/Profile';
import { JobCard } from './JobUi';

/** The candidate's own hiring desk. Every confirmation here can be made by the candidate alone. */
export function MyHiring({ openJob }: { openJob: (id: string) => void }) {
  const { t, hi } = useTalentCopy();
  const { data, error, reload, setData } = useTalentLoad<TalentMyHiring>('me/hiring');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(false);
  const [own, setOwn] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setMsg(null);
    try {
      setData(await talentSend<TalentMyHiring>(`me/hiring/${path}`, body));
    } catch (e) {
      setMsg(talentError(e));
    } finally {
      setBusy(false);
    }
  };
  const invitation = async (id: string, accept: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      await talentSend(`me/hiring/invitations/${id}/reply`, { accept, sharePhone: phone, confirmCurrentEmployer: own === id });
      setOwn(null);
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TALENT_CURRENT_EMPLOYER') setOwn(id);
      else setMsg(talentError(e));
    } finally {
      setBusy(false);
    }
  };
  const offers = data.offers.filter((o) => o.status === 'SENT');
  const past = data.offers.filter((o) => o.status !== 'SENT');
  const empty = !data.invitations.length && !data.interviews.length && !data.offers.length && !data.placements.length && !data.assessments.length;
  const sure = (label: string, go: () => void) => confirmAction(`${label}?`, go, t('confirm'), t('back'));
  return (
    <View style={base.gap}>
      <TopNote tone="bad" text={msg} />
      {empty && <Empty text={t('nothingYet')} />}
      {data.invitations.length > 0 && <Txt kind="h2">{t('invitations')}</Txt>}
      {data.invitations.map((i) => (
        <View key={i.id} style={base.gap}>
          <JobCard job={i.vacancy} onOpen={openJob} />
          {!!i.message && <Note text={i.message} />}
          <Check label={t('sharePhone')} checked={phone} onChange={setPhone} />
          {own === i.id && <Note tone="bad" text={t('yourEmployer')} />}
          <Row><Btn kind="primary" label={own === i.id ? t('confirmApply') : t('apply')} disabled={busy} onPress={() => void invitation(i.id, true)} /><Btn label={t('decline')} disabled={busy} onPress={() => void invitation(i.id, false)} /></Row>
        </View>
      ))}
      {offers.length > 0 && <Txt kind="h2">{t('offers')}</Txt>}
      {offers.map((o) => (
        <Box key={o.id}>
          <Txt kind="strong">{o.title}</Txt><Txt kind="muted">{o.employerName}</Txt>
          <OfferFacts o={o} />
          <Txt kind="muted">{t('offerAdvice')}</Txt>
          <Btn kind="primary" label={t('acceptOffer')} disabled={busy} onPress={() => sure(`${t('acceptOffer')}: ${o.employerName}`, () => void act(`offers/${o.id}/reply`, { accept: true }))} />
          <Ask label={t('decline')} busy={busy} go={(reason) => act(`offers/${o.id}/reply`, { accept: false, reason })} />
        </Box>
      ))}
      {data.placements.length > 0 && <Txt kind="h2">{t('joining')}</Txt>}
      {data.placements.map((p) => (
        <Box key={p.id}>
          <Txt kind="muted">{p.employerName}</Txt>
          <PlacementFacts p={p} />
          {['AWAITING_JOINING', 'JOINED'].includes(p.status) && <StartForm busy={busy} save={(startDate) => void act(`placements/${p.id}/start`, { startDate })} />}
          {p.status === 'AWAITING_JOINING' && <Ask label={t('cancelJoining')} busy={busy} go={(reason) => act(`placements/${p.id}/cancel`, { reason })} />}
        </Box>
      ))}
      {data.interviews.length > 0 && <Txt kind="h2">{t('interviews')}</Txt>}
      {data.interviews.map((i) => {
        const started = new Date(i.startsAt).getTime() <= now;
        const reply = (r: string) => void act(`interviews/${i.id}/reply`, { reply: r });
        return (
          <Box key={i.id}>
            <TitleChip title={i.title} chip={word(i.status, hi)} />
            <Txt kind="muted">{i.employerName}</Txt>
            <Txt kind="strong">{when(i.startsAt)} · {i.durationMinutes} min</Txt>
            <Txt kind="muted">{word(i.mode, hi)} · {i.location}</Txt>
            {!!i.message && <Txt>{i.message}</Txt>}
            {!!i.reason && <Note text={i.reason} />}
            {i.status === 'SCHEDULED' && !started && (
              <>
                <Row><Chip text={word(i.reply === 'PENDING' ? 'SENT' : i.reply, hi)} /></Row>
                <Row>
                  <Btn kind="primary" label={t('confirm')} disabled={busy || i.reply === 'CONFIRMED'} onPress={() => reply('CONFIRMED')} />
                  <Btn label={t('askOtherTime')} disabled={busy} onPress={() => reply('RESCHEDULE_REQUESTED')} />
                  <Btn kind="danger" label={t('decline')} disabled={busy} onPress={() => sure(t('decline'), () => reply('DECLINED'))} />
                </Row>
              </>
            )}
            {started && ['SCHEDULED', 'COMPLETED'].includes(i.status) && (i.attendedConfirmedAt ? <Row><Chip tone="ok" text={t('iAttended')} /></Row> : <Btn label={t('iAttended')} disabled={busy} onPress={() => void act(`interviews/${i.id}/attended`)} />)}
            {i.status === 'NO_SHOW' && <Ask label={t('contest')} busy={busy} go={(reason) => act(`interviews/${i.id}/contest`, { reason })} />}
          </Box>
        );
      })}
      {data.assessments.length > 0 && <Txt kind="h2">{t('assessments')}</Txt>}
      {data.assessments.map((a) => <Box key={a.id}><Txt kind="strong">{a.title}</Txt><Txt kind="muted">{a.jobTitle} · {word(a.status, hi)}{a.scheduledAt ? ` · ${when(a.scheduledAt)}` : ''}</Txt>{!!a.instructions && <Txt>{a.instructions}</Txt>}</Box>)}
      {past.length > 0 && <Expand label={`${t('ended')} (${past.length})`}>{past.map((o) => <Box key={o.id}><Txt kind="strong">{o.title} · {o.employerName}</Txt><OfferFacts o={o} /></Box>)}</Expand>}
    </View>
  );
}
