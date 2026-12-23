import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../../navigation/types';
import { homeApi, money, useLoad, useLang } from '../../lib/home';
import { useReloadOnFocus } from '../../lib/use-reload-on-focus';
import { Box, Btn, Note, Row, Txt } from '../../components/owner/kit';
import { Page } from '../../components/jobs/JobUi';
import { Loading, useAct } from '../../components/home-services/HomeUi';

interface Campaign {
  id: string; title: string; society: { name: string; locality: string; city: string; postalCode: string }; provider: { displayName: string; kind: string }; service: string | null; pricePaise: number | null; discountPct: number;
  joined: number; minParticipants: number; maxParticipants: number; startsAt: string; joinBy: string; status: string; condition: string;
}
/** One visit to a housing society, with a separate booking for every resident. */
export default function HomeCommunityScreen({ navigation }: NativeStackScreenProps<AccountStackParamList, 'HomeCommunity'>) {
  const { tr, when } = useLang();
  const { data, error, reload } = useLoad<Campaign[]>('home/campaigns');
  const { data: addresses, reload: reloadAddresses } = useLoad<{ id: string; label: string; house: string; postalCode: string }[]>('home/me/addresses');
  const { act, busy, banner } = useAct(reload);
  useReloadOnFocus(reloadAddresses);
  const price = (id: string, approve: boolean) => void act(() => homeApi(`home/me/campaigns/${id}/price`, 'POST', { approve }), approve ? 'Booked at the normal price' : 'Declined');
  return (
    <Page>
      <Txt>{tr('One visit to your society, several residents, one individual booking and payment each. Other residents never see your name or flat.')}</Txt>
      {banner}
      {!data && <Loading error={error} retry={reload} />}
      {data?.length === 0 && <Note text={tr('No society visits are planned yet.')} />}
      {data?.map((c) => {
        const mine = addresses?.filter((a) => a.postalCode === c.society.postalCode);
        return (
          <Box key={c.id}>
            <Txt kind="strong">{c.title}</Txt>
            <Txt kind="muted">{c.society.name}, {c.society.locality} · {c.provider.displayName}</Txt>
            <Txt>{tr(`${c.service}${c.pricePaise != null ? ` · ${money(c.pricePaise)}` : ''} · ${c.discountPct}% group discount`)}</Txt>
            <Txt kind="muted">{tr(`${when(c.startsAt)} · join by ${when(c.joinBy)} · ${c.joined} joined, ${c.minParticipants} needed`)}</Txt>
            <Note text={tr(c.condition)} />
            {c.status === 'OPEN' && mine?.length === 0 && <><Txt kind="muted">{tr(`Save an address in PIN ${c.society.postalCode} to join.`)}</Txt><Btn label={tr('Saved addresses')} onPress={() => navigation.navigate('HomeAccount', { tab: 'addresses' })} /></>}
            {c.status === 'OPEN' && mine?.map((a) => <Btn key={a.id} kind="primary" label={tr(`Join from ${a.label} (${a.house})`)} disabled={busy} onPress={() => void act(() => homeApi(`home/me/campaigns/${c.id}/join`, 'POST', { addressId: a.id }), 'Joined')} />)}
            {c.status === 'BELOW_MINIMUM' && <Row><Btn kind="primary" label={tr('Book at the normal price')} disabled={busy} onPress={() => price(c.id, true)} /><Btn label={tr('No thanks')} disabled={busy} onPress={() => price(c.id, false)} /></Row>}
          </Box>
        );
      })}
    </Page>
  );
}
