import { useState } from 'react';
import { Image, ScrollView, StyleSheet } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../../navigation/types';
import { hasPlace, homeApi, money, placeQuery, useBag, useLang, useLoad, usePlace, type HomeCard } from '../../lib/home';
import { radius, space } from '../../lib/theme';
import { Box, Btn, Check, Facts, Input, Note, Row, Select, Txt } from '../../components/owner/kit';
import { Page } from '../../components/jobs/JobUi';
import { BagBar, Checked, KindBadge, Loading, Person, PlacePicker, ProfessionalCard, ratingText, useAct } from '../../components/home-services/HomeUi';

const SORTS = [{ id: 'RECOMMENDED', label: 'Recommended' }, { id: 'FASTEST', label: 'Available first' }, { id: 'PRICE', label: 'Lowest price' }, { id: 'RATING', label: 'Highest rating' }];
const SENT: [string, string][] = [['service', 'service'], ['q', 'q'], ['kind', 'kind'], ['sort', 'sort'], ['max', 'maxPricePaise'], ['language', 'language'], ['page', 'page']];

export default function HomeSearchScreen({ navigation, route }: NativeStackScreenProps<AccountStackParamList, 'HomeSearch'>) {
  const { t } = useLang();
  const [place] = usePlace();
  const [f, setF] = useState<Record<string, string>>(route.params?.filters ?? {});
  const [text, setText] = useState(f.q ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const q = new URLSearchParams(placeQuery(place));
  for (const [from, to] of SENT) if (f[from]) q.set(to, f[from]);
  if (f.instant) q.set('instant', 'true');
  const { data, error, reload } = useLoad<{ total: number; page: number; pageSize: number; items: HomeCard[] }>(hasPlace(place) ? `home/search?${q.toString()}` : null);
  const set = (k: string, v: string | null) => setF((o) => {
    const n = { ...o };
    if (v) n[k] = v; else delete n[k];
    if (k !== 'page') delete n.page;
    return n;
  });
  const items = (data?.items ?? []).filter((c) => !f.provider || c.providerId === f.provider);
  const compared = items.filter((c) => picked.includes(c.id));
  const open = (id: string) => navigation.navigate('HomeProfessional', { id });
  const toggle = (k: string, v: string) => () => set(k, f[k] === v ? null : v);
  return (
    <Page topKey={f.page ?? ''} footer={<BagBar onContinue={() => navigation.navigate('HomeBooking')} />}>
      <PlacePicker />
      <Box>
        <Input label={t('search')} value={text} max={80} onChange={setText} />
        <Btn kind="primary" label={t('find')} onPress={() => set('q', text.trim())} />
        <Row>
          <Btn kind={f.instant ? 'primary' : 'ghost'} label="⚡ Available now" onPress={toggle('instant', '1')} />
          <Btn kind={f.kind === 'SALON_MANAGED' ? 'primary' : 'ghost'} label="Salon professionals" onPress={toggle('kind', 'SALON_MANAGED')} />
          <Btn kind={f.kind === 'INDEPENDENT_PROFESSIONAL' ? 'primary' : 'ghost'} label="Independent" onPress={toggle('kind', 'INDEPENDENT_PROFESSIONAL')} />
          {!!f.service && <Btn label={`${f.service.replace(/-/g, ' ')} ✕`} onPress={() => set('service', null)} />}
          {!!f.max && <Btn label={`Up to ${money(Number(f.max))} ✕`} onPress={() => set('max', null)} />}
          {!!f.provider && <Btn label="One salon only ✕" onPress={() => set('provider', null)} />}
        </Row>
        <Select label="Sort" value={f.sort ?? 'RECOMMENDED'} options={SORTS} onChange={(v) => set('sort', v)} />
      </Box>
      {!!f.comfort && <Note text={`You mentioned a preference for a ${f.comfort === 'FEMALE' ? 'woman' : 'man'}. FastQue does not record professionals' gender, so please check the profile or ask before booking.`} />}
      {!hasPlace(place) && <Note text="Enter your PIN code or use your location to see who can come to you." />}
      {hasPlace(place) && (error ? <Loading error={error} retry={reload} /> : !data && <Loading />)}
      {compared.length > 1 && (
        <Box>
          <Txt kind="h2">Compare</Txt>
          {compared.map((c) => (
            <Box key={c.id}>
              <Txt kind="strong">{c.name}</Txt>
              <Facts rows={[['Type', c.label], ['From', c.fromPaise != null ? money(c.fromPaise) : '—'], ['Rating', ratingText(c.rating, c.reviewCount)], ['Completed', String(c.completedServices)], ['Checks', c.badges.map((b) => b.label).join(', ') || 'None completed']]} />
            </Box>
          ))}
        </Box>
      )}
      {hasPlace(place) && data && !items.length && <Note text="No eligible professional covers this location for your choice. Try removing a filter, another service, or a nearby PIN code." />}
      {hasPlace(place) && items.map((c) => (
        <ProfessionalCard key={c.id} c={c} onOpen={() => open(c.id)}>
          {(picked.includes(c.id) || picked.length < 4) && <Check label="Compare" checked={picked.includes(c.id)} onChange={(on) => setPicked((p) => (on ? [...p, c.id].slice(0, 4) : p.filter((x) => x !== c.id)))} />}
        </ProfessionalCard>
      ))}
      {data && data.total > data.pageSize && (
        <Row>
          <Btn label="Back" disabled={data.page <= 1} onPress={() => set('page', String(data.page - 1))} />
          <Txt kind="muted">Page {data.page}</Txt>
          <Btn label="Next" disabled={data.page * data.pageSize >= data.total} onPress={() => set('page', String(data.page + 1))} />
        </Row>
      )}
    </Page>
  );
}

type Profile = HomeCard & { portfolioUrls: string[]; coverage: string[]; reviews: { overall: number; comment: string | null; response: string | null; createdAt: string }[] };
export function HomeProfessionalScreen({ navigation, route }: NativeStackScreenProps<AccountStackParamList, 'HomeProfessional'>) {
  const { id } = route.params;
  const { t, lang } = useLang();
  const [bag, setBag] = useBag();
  const { data: p, error, reload } = useLoad<Profile>(`home/professionals/${id}`);
  const { act, busy, banner } = useAct();
  if (!p) return <Page><Loading error={error} retry={reload} /></Page>;
  return (
    <Page footer={<BagBar onContinue={() => navigation.navigate('HomeBooking')} />}>
      <Box>
        <Person name={p.name} url={p.photoUrl}><Txt kind="muted">{ratingText(p.rating, p.reviewCount)}</Txt></Person>
        <Row><KindBadge kind={p.kind} label={p.label} /><Checked badges={p.badges} /></Row>
        {!!p.bio && <Txt>{p.bio}</Txt>}
        <Txt kind="muted">{p.yearsExperience != null ? `${p.yearsExperience} years of experience · ` : ''}{p.completedServices} completed home services{p.languages.length ? ` · Speaks ${p.languages.join(', ')}` : ''}</Txt>
        <Txt kind="muted">Serves: {p.coverage.join(', ')}</Txt>
        <Btn label="♥ Save to favourites" disabled={busy} onPress={() => void act(() => homeApi(`home/me/favorites/${id}`, 'PUT'), 'Saved to favourites')} />
      </Box>
      {banner}
      <Txt kind="h2">Services and prices</Txt>
      {p.services.map((x) => {
        const mine = (b: { offeringId?: string; professionalId?: string }) => b.offeringId === x.offeringId && b.professionalId === p.id;
        const inBag = bag.some(mine);
        const name = lang === 'hi' ? x.nameHi : x.name;
        return (
          <Box key={x.offeringId}>
            <Txt kind="strong">{name}</Txt>
            <Txt kind="muted">{x.durationMinutes} min{x.productPaise ? ` · products and materials ${money(x.productPaise)} extra` : ''}</Txt>
            <Txt kind="big">{money(x.pricePaise)}</Txt>
            <Btn kind={inBag ? 'ghost' : 'primary'} label={inBag ? t('remove') : t('add')} a11y={`${inBag ? t('remove') : t('add')}: ${name}`}
              onPress={() => setBag(inBag ? bag.filter((b) => !mine(b)) : [...bag, { offeringId: x.offeringId, serviceCode: x.code, name: x.name, quantity: 1, professionalId: p.id, providerId: p.providerId, providerName: p.name }])} />
          </Box>
        );
      })}
      {p.portfolioUrls.length > 0 && (
        <>
          <Txt kind="h2">Portfolio</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>{p.portfolioUrls.map((u) => <Image key={u} source={{ uri: u }} style={s.shot} accessibilityLabel="Portfolio" />)}</ScrollView>
        </>
      )}
      <Txt kind="h2">Reviews</Txt>
      {!p.reviews.length && <Note text="No reviews yet. Only customers with a completed booking can review." />}
      {p.reviews.map((r, i) => <Box key={i}><Txt kind="strong">★ {r.overall}</Txt>{!!r.comment && <Txt>{r.comment}</Txt>}{!!r.response && <Txt kind="muted">Response: {r.response}</Txt>}</Box>)}
    </Page>
  );
}
const s = StyleSheet.create({ strip: { gap: space[2] }, shot: { width: 180, height: 140, borderRadius: radius.md } });
