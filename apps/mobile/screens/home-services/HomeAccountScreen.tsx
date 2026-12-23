import { useState } from 'react';
import { Share, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../../navigation/types';
import { homeApi, money, useLang, useLoad, when, type HomeBookingDto } from '../../lib/home';
import { useReloadOnFocus } from '../../lib/use-reload-on-focus';
import { base, Box, Btn, confirmAction, DateTimeField, istPlus, istToIso, Note, Row, Select, Split, Tabs, Txt } from '../../components/owner/kit';
import { Page } from '../../components/jobs/JobUi';
import { AddressForm, addressBody, addressReady, EMPTY_ADDRESS, type Addr } from '../../components/home-services/AddressForm';
import { KindBadge, Loading, useAct } from '../../components/home-services/HomeUi';

const TABS = [
  { id: 'active', label: 'Upcoming & active' }, { id: 'history', label: 'History' }, { id: 'favourites', label: 'Favourite professionals' }, { id: 'addresses', label: 'Saved addresses' }, { id: 'recurring', label: 'Repeat bookings' }, { id: 'privacy', label: 'Privacy' },
];
type Nav = NativeStackScreenProps<AccountStackParamList, 'HomeAccount'>['navigation'];

export default function HomeAccountScreen({ navigation, route }: NativeStackScreenProps<AccountStackParamList, 'HomeAccount'>) {
  const tab = TABS.find((x) => x.id === route.params?.tab)?.id ?? 'active';
  return (
    <Page topKey={tab}>
      <Txt kind="muted">Visits to your home. Salon appointments stay under Bookings.</Txt>
      <Btn kind="primary" label="Book a home service" onPress={() => navigation.navigate('HomeServices')} />
      <Tabs label="Home services" tabs={TABS} value={tab} onChange={(x) => navigation.setParams({ tab: x })} />
      {(tab === 'active' || tab === 'history') && <Bookings key={tab} scope={tab} navigation={navigation} />}
      {tab === 'favourites' && <Favourites navigation={navigation} />}
      {tab === 'addresses' && <Addresses />}
      {tab === 'recurring' && <Recurring />}
      {tab === 'privacy' && <Privacy />}
    </Page>
  );
}

function Bookings({ scope, navigation }: { scope: string; navigation: Nav }) {
  const { status: label } = useLang();
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad<{ total: number; items: HomeBookingDto[] }>(`home/me/bookings?scope=${scope}&page=${page}`);
  const { data: tips } = useLoad<{ service: string; typicalDays: number; nextAround: string; basis: string }[]>(scope === 'active' ? 'home/me/suggestions' : null);
  useReloadOnFocus(reload);
  if (!data) return <Loading error={error} retry={reload} />;
  return (
    <View style={base.gap}>
      {!data.items.length && <Note text="No home services here." />}
      {data.items.map((b) => (
        <Box key={b.code}>
          <Split><View style={base.grow}><Txt kind="strong">{label(b.status)}</Txt></View><Txt kind="strong">{money(b.totalPaise)}</Txt></Split>
          <Txt>{b.items.map((i) => i.name).join(', ')} · {when(b.serviceStart)}</Txt>
          <Row><KindBadge kind={b.provider.kind} label={b.provider.label} />{b.professional && <Txt kind="muted">{b.professional.name}</Txt>}</Row>
          <Btn label="Open booking" a11y={`Open booking ${b.code}`} onPress={() => navigation.navigate('HomeTracking', { code: b.code })} />
        </Box>
      ))}
      {data.total > 20 && <Row><Btn label="Back" disabled={page <= 1} onPress={() => setPage(page - 1)} /><Txt kind="muted">Page {page}</Txt><Btn label="Next" disabled={page * 20 >= data.total} onPress={() => setPage(page + 1)} /></Row>}
      {!!tips?.length && <Box><Txt kind="h2">Time for another?</Txt>{tips.map((x) => <Txt key={x.service}>{x.service}: you usually book about every {x.typicalDays} days ({x.basis}); next around {when(x.nextAround)}</Txt>)}</Box>}
    </View>
  );
}

function Favourites({ navigation }: { navigation: Nav }) {
  const { data, error, reload } = useLoad<{ professionalId: string; professional: { displayName: string; provider: { displayName: string } } }[]>('home/me/favorites');
  const { act, busy, banner } = useAct(reload);
  if (!data) return <Loading error={error} retry={reload} />;
  return (
    <View style={base.gap}>
      {banner}
      {!data.length && <Note text="No favourites yet." />}
      {data.map((f) => (
        <Box key={f.professionalId}>
          <Txt kind="strong">{f.professional.displayName}</Txt><Txt kind="muted">{f.professional.provider.displayName}</Txt>
          <Row><Btn kind="primary" label="Open" a11y={`Open ${f.professional.displayName}`} onPress={() => navigation.navigate('HomeProfessional', { id: f.professionalId })} /><Btn label="Remove" a11y={`Remove ${f.professional.displayName}`} disabled={busy} onPress={() => void act(() => homeApi(`home/me/favorites/${f.professionalId}`, 'DELETE'), 'Removed')} /></Row>
        </Box>
      ))}
    </View>
  );
}

function Addresses() {
  const { t } = useLang();
  const { data, error, reload } = useLoad<Addr[]>('home/me/addresses');
  const { act, busy, banner } = useAct(reload);
  const [form, setForm] = useState(EMPTY_ADDRESS);
  if (!data) return <Loading error={error} retry={reload} />;
  return (
    <View style={base.gap}>
      {banner}
      {data.map((a) => (
        <Box key={a.id}>
          <Txt kind="strong">{a.label}</Txt>
          <Txt>{[a.house, a.building, a.street, a.locality, a.landmark, a.city, a.postalCode].filter(Boolean).join(', ')}</Txt>
          <Btn kind="danger" label={t('remove')} a11y={`${t('remove')}: ${a.label}, ${a.house}`} disabled={busy} onPress={() => confirmAction('Remove this address?', () => void act(() => homeApi(`home/me/addresses/${a.id}`, 'DELETE'), 'Removed'), 'Remove', 'Keep')} />
        </Box>
      ))}
      <Box>
        <Select label="Type" value={form.label} options={[{ id: 'HOME', label: 'Home' }, { id: 'WORK', label: 'Work' }, { id: 'OTHER', label: 'Other' }]} onChange={(label) => setForm({ ...form, label })} />
        <AddressForm value={form} onChange={setForm} />
        <Btn kind="primary" label={t('save')} disabled={busy || !addressReady(form)} onPress={() => void act(() => homeApi('home/me/addresses', 'POST', addressBody(form)), 'Saved').then((ok) => { if (ok) setForm(EMPTY_ADDRESS); })} />
      </Box>
    </View>
  );
}

interface Plan { id: string; intervalDays: number; nextStart: string; status: string; lastOutcome: string | null; professional: { displayName: string } }
function Recurring() {
  const { data, error, reload } = useLoad<Plan[]>('home/me/recurring');
  const { data: addresses } = useLoad<Addr[]>('home/me/addresses');
  const { data: favs } = useLoad<{ professionalId: string; professional: { displayName: string } }[]>('home/me/favorites');
  const { data: cats } = useLoad<{ services: { code: string; name: string }[] }[]>('home/categories');
  const { act, busy, banner } = useAct(reload);
  const [f, setF] = useState({ pro: '', svc: '', addr: '', days: '7', at: '' });
  if (!data) return <Loading error={error} retry={reload} />;
  const services = [...new Map((cats ?? []).flatMap((c) => c.services).map((x) => [x.code, x])).values()];
  const pro = f.pro || favs?.[0]?.professionalId || '';
  const addr = f.addr || addresses?.[0]?.id || '';
  const svc = f.svc || services[0]?.code || '';
  const create = () => void act(() => homeApi('home/me/recurring', 'POST', { professionalId: pro, addressId: addr, items: [{ serviceCode: svc, quantity: 1 }], intervalDays: Number(f.days), firstStart: istToIso(f.at), paymentMethod: 'CASH' }), 'Repeat booking created').then((ok) => { if (ok) setF({ ...f, at: '' }); });
  const change = (p: Plan, status: string) => void act(() => homeApi(`home/me/recurring/${p.id}`, 'PUT', { status }));
  return (
    <View style={base.gap}>
      <Txt>Each visit is requested only if the same professional is really free. If not, nothing is booked and you are told; nobody else is sent.</Txt>
      {banner}
      {data.map((p) => (
        <Box key={p.id}>
          <Txt kind="strong">{p.professional.displayName} · every {p.intervalDays} days</Txt>
          <Txt kind="muted">{p.status.toLowerCase()} · next {when(p.nextStart)}{p.lastOutcome ? ` · ${p.lastOutcome}` : ''}</Txt>
          {p.status !== 'CANCELLED' && <Row><Btn label={p.status === 'ACTIVE' ? 'Pause' : 'Resume'} disabled={busy} onPress={() => change(p, p.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')} /><Btn kind="danger" label="Cancel" disabled={busy} onPress={() => confirmAction('Cancel this repeat booking?', () => change(p, 'CANCELLED'), 'Cancel it', 'Keep')} /></Row>}
        </Box>
      ))}
      {favs?.length && addresses?.length ? (
        <Box>
          <Select label="Favourite professional" value={pro} options={favs.map((x) => ({ id: x.professionalId, label: x.professional.displayName }))} onChange={(v) => setF({ ...f, pro: v })} />
          <Select label="Service" value={svc} options={services.map((x) => ({ id: x.code, label: x.name }))} onChange={(v) => setF({ ...f, svc: v })} />
          <Select label="Address" value={addr} options={addresses.map((a) => ({ id: a.id, label: `${a.label}: ${a.house}` }))} onChange={(v) => setF({ ...f, addr: v })} />
          <Select label="Repeat" value={f.days} options={[{ id: '7', label: 'Weekly' }, { id: '14', label: 'Every 2 weeks' }, { id: '21', label: 'Every 3 weeks' }, { id: '30', label: 'Monthly' }]} onChange={(v) => setF({ ...f, days: v })} />
          <DateTimeField label="First visit (IST)" value={f.at} min={istPlus(1)} onChange={(v) => setF({ ...f, at: v })} />
          <Btn kind="primary" label="Create" disabled={busy || !f.at || !svc} onPress={create} />
        </Box>
      ) : <Note text="Save a favourite professional and an address to set up repeat bookings." />}
    </View>
  );
}

function Privacy() {
  const { act, busy, banner } = useAct();
  return (
    <Box>
      {banner}
      <Txt>Get a copy of your home-service data, or remove saved addresses, favourites and repeat plans. Booking and payment history is kept for legal and dispute reasons.</Txt>
      <Btn label="Get my data" disabled={busy} onPress={() => void act(async () => { const d = await homeApi<unknown>('home/me/export'); await Share.share({ title: 'fastque-home-my-data.json', message: JSON.stringify(d, null, 2) }); }, '')} />
      <Btn kind="danger" label="Remove my saved data" disabled={busy} onPress={() => confirmAction('Remove saved home-service data? This cannot be undone.', () => void act(() => homeApi('home/me/data', 'DELETE'), 'Removed'), 'Remove', 'Keep')} />
    </Box>
  );
}
