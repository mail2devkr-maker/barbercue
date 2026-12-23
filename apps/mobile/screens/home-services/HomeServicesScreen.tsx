import { useState } from 'react';
import { Pressable } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HomeIntent } from '@barbercue/shared';
import type { AccountStackParamList } from '../../navigation/types';
import { hasPlace, homeApi, money, placeQuery, useLang, useLoad, usePlace, type HomeCard } from '../../lib/home';
import { useReloadOnFocus } from '../../lib/use-reload-on-focus';
import { Box, Btn, Chip, Input, Note, Row, Txt } from '../../components/owner/kit';
import { Page } from '../../components/jobs/JobUi';
import { BagBar, Loading, PlacePicker, ProfessionalCard, useAct } from '../../components/home-services/HomeUi';
import { hiText } from '../../lib/hi-text';

interface Landing {
  flags: Record<string, boolean>;
  categories: { code: string; group: string; name: string; nameHi: string; services: { code: string; name: string; nameHi: string; durationMinutes: number }[] }[];
  popular: { code: string; name: string; nameHi: string }[];
  offers: { code: string; title: string; provider: string }[];
  packages: { id: string; title: string; description: string | null; pricePaise: number; offeringIds: string[]; provider: { id: string; displayName: string; kind: string } }[];
  recentProfessionals: { id: string; displayName: string }[];
  favorites: { id: string; displayName: string }[];
  campaigns: { id: string; title: string; society: { name: string; locality: string } }[];
}
interface SearchDto { total: number; items: HomeCard[]; salons: { providerId: string; name: string; locality: string | null; professionals: number; fromPaise: number | null }[] }
type Props = NativeStackScreenProps<AccountStackParamList, 'HomeServices'>;

/** A tappable word: a service, a professional or a plan. */
const Pick = ({ text, onPress }: { text: string; onPress: () => void }) => <Pressable accessibilityRole="button" accessibilityLabel={text} hitSlop={6} onPress={onPress}><Chip text={text} /></Pressable>;

export default function HomeServicesScreen({ navigation }: Props) {
  const { t, lang, tr } = useLang();
  const [place] = usePlace();
  const [text, setText] = useState('');
  const { data, error, reload } = useLoad<Landing>('home/me/landing');
  const { data: near, error: nearError, reload: reloadNear } = useLoad<SearchDto>(hasPlace(place) ? `home/search?${placeQuery(place)}` : null);
  useReloadOnFocus(reload);
  const { act, busy, banner } = useAct();
  const label = (x: { name: string; nameHi: string }) => (lang === 'hi' ? hiText(x.nameHi) : x.name);
  const search = (filters: Record<string, string>) => navigation.navigate('HomeSearch', { filters });
  const pro = (id: string) => navigation.navigate('HomeProfessional', { id });
  const ask = () => {
    if (text.trim().length < 2) return;
    void act(async () => {
      const { intent } = await homeApi<{ intent: HomeIntent }>('home/understand', 'POST', { text });
      search({
        ...(intent.serviceCodes[0] ? { service: intent.serviceCodes[0] } : { q: text.trim().slice(0, 80) }), ...(intent.maxPricePaise ? { max: String(intent.maxPricePaise) } : {}), ...(intent.mode === 'INSTANT' ? { instant: '1' } : {}),
        ...(intent.providerKind ? { kind: intent.providerKind } : {}), ...(intent.wantsCheapest ? { sort: 'PRICE' } : {}), ...(intent.comfortPreference ? { comfort: intent.comfortPreference } : {}),
      });
    }, '');
  };
  return (
    <Page footer={<BagBar onContinue={() => navigation.navigate('HomeBooking')} />}>
      <Txt kind="h1">{t('tagline')}</Txt>
      <Txt>{tr('Book a barber, stylist or beautician from a salon near you, or an independent professional. See the full price first. Pay them directly after the service.')}</Txt>
      <Row><Btn label={tr('My home bookings')} onPress={() => navigation.navigate('HomeAccount')} /><Btn label={tr('Community')} onPress={() => navigation.navigate('HomeCommunity')} /></Row>
      <PlacePicker />
      <Box>
        <Input label={t('search')} value={text} max={300} placeholder={tr(lang === 'hi' ? hiText('जैसे: रविवार सुबह हेयरकट, ₹500 से कम') : 'e.g. haircut Sunday morning under ₹500')} onChange={setText} />
        <Btn kind="primary" label={t('find')} disabled={busy || text.trim().length < 2} onPress={ask} />
        <Row>
          {data?.flags.HOME_INSTANT_BOOKING_ENABLED && <Btn label={`⚡ ${t('bookNow')}`} onPress={() => search({ instant: '1' })} />}
          {data?.flags.HOME_SCHEDULED_BOOKING_ENABLED && <Btn label={`🗓 ${t('schedule')}`} onPress={() => search({})} />}
        </Row>
      </Box>
      {banner}
      {!data && <Loading error={error} retry={reload} />}
      {!!data?.popular.length && <><Txt kind="h2">{tr('Popular services')}</Txt><Row>{data.popular.map((p) => <Pick key={p.code} text={label(p)} onPress={() => search({ service: p.code })} />)}</Row></>}
      {hasPlace(place) && !near && <Loading error={nearError} retry={reloadNear} />}
      {hasPlace(place) && near && (
        <>
          <Txt kind="h2">{tr('Nearby salons offering home services')}</Txt>
          {!near.salons.length && <Note text={tr('No salon covers this location yet.')} />}
          {near.salons.map((x) => (
            <Box key={x.providerId}>
              <Txt kind="strong">{x.name}</Txt>
              <Txt kind="muted">{tr(`${x.locality} · ${x.professionals} home professionals`)}</Txt>
              {x.fromPaise != null && <Txt kind="strong">{tr(`from ${money(x.fromPaise)}`)}</Txt>}
              <Btn label={tr('See their professionals')} a11y={tr(`See their professionals: ${x.name}`)} onPress={() => search({ provider: x.providerId, kind: 'SALON_MANAGED' })} />
            </Box>
          ))}
          <Txt kind="h2">{tr('Available professionals')}</Txt>
          {!near.items.length && <Note text={tr('Nobody covers this location yet. Try another PIN code.')} />}
          {near.items.slice(0, 6).map((c) => <ProfessionalCard key={c.id} c={c} onOpen={() => pro(c.id)} />)}
        </>
      )}
      {data && (data.favorites.length > 0 || data.recentProfessionals.length > 0) && (
        <>
          <Txt kind="h2">{tr('Your professionals')}</Txt>
          <Row>
            {data.favorites.map((f) => <Pick key={f.id} text={`♥ ${f.displayName}`} onPress={() => pro(f.id)} />)}
            {data.recentProfessionals.filter((r) => !data.favorites.some((f) => f.id === r.id)).map((r) => <Pick key={r.id} text={r.displayName} onPress={() => pro(r.id)} />)}
          </Row>
        </>
      )}
      {data?.categories.map((c) => <Box key={c.code}><Txt kind="h2">{label(c)}</Txt><Row>{c.services.map((x) => <Pick key={x.code} text={label(x)} onPress={() => search({ service: x.code })} />)}</Row></Box>)}
      {!!data?.packages.length && <Txt kind="h2">{tr('Packages')}</Txt>}
      {data?.packages.map((p) => (
        <Box key={p.id}>
          <Txt kind="strong">{p.title}</Txt><Txt kind="muted">{p.provider.displayName}{p.description ? ` · ${p.description}` : ''}</Txt><Txt kind="strong">{money(p.pricePaise)}</Txt>
          <Btn kind="primary" label={tr('Book this package')} a11y={tr(`Book this package: ${p.title}`)} onPress={() => navigation.navigate('HomeBooking', { packageId: p.id, providerId: p.provider.id, offers: p.offeringIds.join(',') })} />
        </Box>
      ))}
      {!!data?.offers.length && <><Txt kind="h2">{tr('Offers')}</Txt><Row>{data.offers.map((o) => <Chip key={o.code} text={`${o.title} · ${o.code} · ${o.provider}`} />)}</Row></>}
      {!!data?.campaigns.length && <><Txt kind="h2">{tr('FastQue Home Community')}</Txt><Row>{data.campaigns.map((c) => <Pick key={c.id} text={`${c.title} · ${c.society.name}`} onPress={() => navigation.navigate('HomeCommunity')} />)}</Row></>}
      <Box>
        <Txt kind="h2">{tr('Trust and safety')}</Txt>
        <Txt>{tr('Every profile says who provides the service: a named salon or an independent professional. A badge names the exact check that was completed and is not a guarantee of safety. Your full address is shown only to the professional who is assigned to you. Start codes make sure the right person begins the service. In an emergency call 112; FastQue does not run an emergency response centre.')}</Txt>
      </Box>
    </Page>
  );
}
