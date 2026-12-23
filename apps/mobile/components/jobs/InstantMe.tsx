import { useState } from 'react';
import { View } from 'react-native';
import type { TalentBookingDto, TalentEarnings, TalentFlags, TalentInstantProfileDto, TalentPage, TalentShiftCard } from '@barbercue/shared';
import { ApiError } from '../../lib/api';
import { askHere } from '../../lib/here';
import { list, rupees, talentError, talentSend, useTalentCopy, useTalentLoad, when } from '../../lib/talent';
import { base, Box, Btn, Check, Chip, confirmAction, DateTimeField, Expand, Input, istToday, istToIso, Loading, Note, Row, Split, Tiles, TimeField, TopNote, Txt } from '../owner/kit';
import { BookingGroups, ShiftFacts, useTalentAct } from '../owner/hire/Instant';
import { Empty, ErrorNote, num, Pager } from '../owner/hire/Profile';
import { Picks } from './Availability';
import { hiText } from '../../lib/hi-text';

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const mins = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
const DAYS: [string, string][] = [['Sun', 'रवि'], ['Mon', 'सोम'], ['Tue', 'मंगल'], ['Wed', 'बुध'], ['Thu', 'गुरु'], ['Fri', 'शुक्र'], ['Sat', 'शनि']];

/** Shift work for the professional: earnings, when they can work, their shifts and open ones. */
export function InstantMe({ onCode }: { onCode: () => void }) {
  const { t } = useTalentCopy();
  const { data: flags } = useTalentLoad<TalentFlags>('public/flags');
  const { data: bookings, error, reload } = useTalentLoad<TalentBookingDto[]>('me/instant/bookings');
  const { data: earn, reload: reloadEarn } = useTalentLoad<TalentEarnings>('me/instant/earnings');
  const { act, msg, busy } = useTalentAct(() => { reload(); reloadEarn(); });
  const [now] = useState(() => Date.now());
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!bookings || !flags) return <Loading />;
  const next = [...new Set(bookings.filter((b) => ['ACCEPTED', 'ARRIVAL_PENDING'].includes(b.status) && new Date(b.startsAt).getTime() > now).map((b) => when(b.startsAt)))];
  return (
    <View style={base.gap}>
      {earn && <Tiles items={[[t('earned'), rupees(earn.confirmedPaise)], [t('awaiting'), rupees(earn.awaitingPaise)], [t('doneShifts'), earn.completedShifts]]} />}
      <TopNote tone="bad" text={msg} />
      {next.length > 0 && <Note text={`${t('g_upcoming')}: ${next.join(' · ')}`} />}
      {flags.instantHiring ? <Availability /> : <Note text={t('instantSoon')} />}
      <BookingGroups bookings={bookings} side="PROFESSIONAL" act={act} reload={reload} busy={busy} onCode={onCode} />
      {flags.instantHiring && <OpenShifts taken={reload} />}
    </View>
  );
}
function Availability() {
  const { data, error, reload } = useTalentLoad<TalentInstantProfileDto>('me/instant');
  if (error) return <ErrorNote error={error} retry={reload} />;
  return data ? <AvailabilityForm initial={data} /> : <Loading />;
}
function AvailabilityForm({ initial }: { initial: TalentInstantProfileDto }) {
  const { t, hi } = useTalentCopy();
  const [p, setP] = useState(initial);
  const [text, setText] = useState({ cities: initial.cities.join(', '), km: String(initial.travelKm), alerts: String(initial.alertsPerDay) });
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null | undefined>(undefined);
  const [off, setOff] = useState({ a: '', b: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (job: Promise<TalentInstantProfileDto>) => {
    setBusy(true);
    setMsg(null);
    return job.then((d) => { setP(d); setMsg({ ok: true, text: hi ? hiText('✓ सेव हो गया') : '✓ Saved' }); return true; }).catch((e: unknown) => { setMsg({ ok: false, text: talentError(e) }); return false; }).finally(() => setBusy(false));
  };
  const save = (enabled: boolean) => void run(talentSend('me/instant', {
    enabled, days: p.days, fromMinute: p.fromMinute, toMinute: p.toMinute, travelKm: num(text.km), cities: list(text.cities), emergency: p.emergency, alertsPerDay: num(text.alerts), quietFrom: p.quietFrom, quietTo: p.quietTo,
    ...(loc === undefined ? {} : { lat: loc?.lat ?? null, lng: loc?.lng ?? null }),
  }, 'PUT'));
  const free = (hours: number) => void run(talentSend('me/instant/now', { hours }, 'PUT'));
  return (
    <Box>
      <Split><View style={base.grow}><Txt kind="h2">{t('instantWork')}</Txt></View><Chip tone={p.enabled ? 'ok' : 'plain'} text={p.enabled ? t('on') : t('off')} /></Split>
      {p.enabled && (p.availableNowUntil
        ? <Row><Chip tone="ok" text={`${t('availableNow')} · ${when(p.availableNowUntil)}`} /><Btn label={t('unavailable')} disabled={busy} onPress={() => free(0)} /></Row>
        : <Row>{[2, 4, 8].map((h) => <Btn key={h} kind={h === 4 ? 'primary' : 'ghost'} label={`${t('availableNow')} ${h} h`} disabled={busy} onPress={() => free(h)} />)}</Row>)}
      {p.enabled && !!p.expiresAt && <Txt kind="muted">{t('reconfirm')} {when(p.expiresAt)}</Txt>}
      <Expand label={t('workPrefs')} startOpen={!initial.enabled}>
        <Picks label={t('days')} options={DAYS.map((d, i) => ({ id: String(i), label: hiText(d[hi ? 1 : 0]) }))} value={p.days.map(String)} onToggle={(id) => setP({ ...p, days: p.days.includes(Number(id)) ? p.days.filter((x) => x !== Number(id)) : [...p.days, Number(id)] })} />
        <View style={base.pair}>
          <View style={base.grow}><TimeField label={t('from')} value={hhmm(p.fromMinute)} onChange={(v) => setP({ ...p, fromMinute: mins(v) })} /></View>
          <View style={base.grow}><TimeField label={t('to')} value={hhmm(p.toMinute)} onChange={(v) => setP({ ...p, toMinute: mins(v) })} /></View>
        </View>
        <Input label={t('travelKm')} value={text.km} keyboard="number-pad" onChange={(km) => setText({ ...text, km })} />
        <Input label={t('preferred')} value={text.cities} onChange={(cities) => setText({ ...text, cities })} />
        <Input label={t('alertsPerDay')} value={text.alerts} keyboard="number-pad" onChange={(alerts) => setText({ ...text, alerts })} />
        <Txt kind="strong">{t('quietHours')}</Txt>
        <View style={base.pair}>
          <View style={base.grow}><TimeField label={t('from')} value={hhmm(p.quietFrom)} onChange={(v) => setP({ ...p, quietFrom: mins(v) })} /></View>
          <View style={base.grow}><TimeField label={t('to')} value={hhmm(p.quietTo)} onChange={(v) => setP({ ...p, quietTo: mins(v) })} /></View>
        </View>
        <Check label={t('emergencyOk')} checked={p.emergency} onChange={(emergency) => setP({ ...p, emergency })} />
        <Row>
          <Btn label={`${loc ? '✓ ' : ''}${t('shareArea')}`} onPress={() => void askHere(2).then((at) => { if (at) setLoc(at); else setMsg({ ok: false, text: t('locationDenied') }); })} />
          {(loc ?? (loc === undefined && p.hasLocation)) && <Btn label={t('forgetArea')} onPress={() => setLoc(null)} />}
        </Row>
        <Txt kind="muted">{t('areaNote')}</Txt>
        <Row><Btn kind="primary" label={p.enabled ? t('saveChanges') : t('turnOn')} disabled={busy} onPress={() => save(true)} />{p.enabled && <Btn label={t('turnOff')} disabled={busy} onPress={() => save(false)} />}</Row>
      </Expand>
      <Expand label={`${t('timeOff')} (${p.timeOff.length})`}>
        {p.timeOff.map((x) => <View key={x.id} style={base.gap}><Txt>{when(x.startsAt)} – {when(x.endsAt)}</Txt><Btn label={t('remove')} disabled={busy} onPress={() => void run(talentSend(`me/instant/time-off/${x.id}`, undefined, 'DELETE'))} /></View>)}
        <DateTimeField label={t('from')} value={off.a} min={istToday()} onChange={(a) => setOff({ ...off, a })} />
        <DateTimeField label={t('to')} value={off.b} min={off.a.slice(0, 10) || istToday()} onChange={(b) => setOff({ ...off, b })} />
        <Btn label={t('add')} disabled={busy || !off.a || !(off.b > off.a)} onPress={() => void run(talentSend('me/instant/time-off', { startsAt: istToIso(off.a), endsAt: istToIso(off.b) })).then((ok) => { if (ok) setOff({ a: '', b: '' }); })} />
      </Expand>
      <TopNote tone={msg?.ok ? 'good' : 'bad'} text={msg?.text} />
    </Box>
  );
}
function OpenShifts({ taken }: { taken: () => void }) {
  const { t } = useTalentCopy();
  const [city, setCity] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [page, setPage] = useState(1);
  const [sent, setSent] = useState('');
  const query = new URLSearchParams({ ...(sent ? { city: sent } : {}), ...(urgent ? { emergency: 'true' } : {}), page: String(page) }).toString();
  const { data, error, reload } = useTalentLoad<TalentPage<TalentShiftCard>>(`me/instant/shifts?${query}`);
  const [phone, setPhone] = useState(false);
  const [own, setOwn] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const take = (c: TalentShiftCard) => {
    setMsg(null);
    setBusy(true);
    talentSend(`me/instant/shifts/${c.id}/take`, { sharePhone: phone, confirmCurrentEmployer: own === c.id })
      .then(() => { setOwn(null); reload(); taken(); })
      .catch((e: unknown) => { if (e instanceof ApiError && e.code === 'TALENT_CURRENT_EMPLOYER') setOwn(c.id); else setMsg(talentError(e)); })
      .finally(() => setBusy(false));
  };
  return (
    <View style={base.gap}>
      <Txt kind="h2">{t('openShifts')}</Txt>
      <Input label={t('where')} value={city} max={80} onChange={setCity} onBlur={() => { setSent(city.trim()); setPage(1); }} />
      <Check label={t('urgent')} checked={urgent} onChange={(on) => { setUrgent(on); setPage(1); }} />
      <Check label={t('sharePhone')} checked={phone} onChange={setPhone} />
      <TopNote tone="bad" text={msg} />
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Loading /> : !data.items.length ? <Empty text={t('noShifts')} /> : data.items.map((c) => (
        <Box key={c.id}>
          <ShiftFacts c={c} />
          <Txt>{c.description}</Txt>
          <Txt kind="muted">{c.placesLeft} / {c.positions} {t('placesLeft')}</Txt>
          {own === c.id && <Note tone="bad" text={t('yourEmployer')} />}
          <Btn kind="primary" label={own === c.id ? t('confirmApply') : c.mode === 'INSTANT' ? t('takeNow') : t('askForShift')} disabled={busy || !c.placesLeft} onPress={() => { if (c.mode === 'INSTANT') confirmAction(t('instantConfirm'), () => take(c), t('confirm'), t('back')); else take(c); }} />
        </Box>
      ))}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
    </View>
  );
}
