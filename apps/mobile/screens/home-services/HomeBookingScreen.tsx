import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../../navigation/types';
import { ApiError } from '../../lib/api';
import { homeApi, istHour, money, newKey, PlainError, useBag, useLang, useLoad, usePlace, type BagItem, type HomeOption, type HomeQuoteDto } from '../../lib/home';
import { base as kit, Box, Btn, Check, Chip, DateField, Expand, Input, istPlus, istToday, Note, Row, Split, Txt } from '../../components/owner/kit';
import { Page } from '../../components/jobs/JobUi';
import { AddressForm, addressBody, addressReady, EMPTY_ADDRESS, type Addr } from '../../components/home-services/AddressForm';
import { Checked, Loading, OptionHead, PriceLines, useAct } from '../../components/home-services/HomeUi';
import { hiText } from '../../lib/hi-text';

/** Bag items grouped by who performs them: one group = one appointment, shown before checkout. */
export function groupBag(bag: BagItem[]): { key: string; title: string; items: BagItem[] }[] {
  const map = new Map<string, BagItem[]>();
  for (const b of bag) {
    const key = b.professionalId ?? b.providerId ?? 'any';
    map.set(key, [...(map.get(key) ?? []), b]);
  }
  return [...map].map(([key, items]) => ({ key, title: items[0].providerName ?? 'Any eligible professional', items }));
}
type Pay = 'CASH' | 'DIRECT_UPI' | 'OTHER_OFFLINE';
type Part = 'all' | 'm' | 'a' | 'e';
const PARTS: [Part, string][] = [['all', 'All'], ['m', 'Morning'], ['a', 'Afternoon'], ['e', 'Evening']];
const partOf = (iso: string): Part => { const h = istHour(iso); return h < 12 ? 'm' : h < 17 ? 'a' : 'e'; };

export default function HomeBookingScreen({ navigation, route }: NativeStackScreenProps<AccountStackParamList, 'HomeBooking'>) {
  const { packageId: pkg, providerId: pkgProvider, offers } = route.params ?? {};
  const { t, lang, tr, time, etaText, when } = useLang();
  const [bag, setBag] = useBag();
  const [place] = usePlace();
  const { data: addresses, error: addressError, reload: reloadAddresses } = useLoad<Addr[]>('home/me/addresses');
  const { data: config } = useLoad<{ flags: Record<string, boolean> }>('home/config');
  const groups = useMemo(() => groupBag(bag), [bag]);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const pkgItems = useMemo<BagItem[] | null>(() => (pkg ? (offers ?? '').split(',').filter(Boolean).map((id) => ({ offeringId: id, serviceCode: '', name: 'Package service', quantity: 1, providerId: pkgProvider })) : null), [pkg, offers, pkgProvider]);
  const group = pkgItems ? { key: 'package', title: 'Package', items: pkgItems } : (groups.find((g) => g.key === groupKey) ?? groups[0]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_ADDRESS, postalCode: place.pincode ?? '' });
  const [mode, setMode] = useState<'INSTANT' | 'SCHEDULED'>('SCHEDULED');
  const [anyOne, setAnyOne] = useState(false);
  const [date, setDate] = useState(istPlus(1));
  const [part, setPart] = useState<Part>('all');
  const [slots, setSlots] = useState<{ startAt: string; available: number }[] | null>(null);
  const [startAt, setStartAt] = useState<string | null>(null);
  const [quote, setQuote] = useState<HomeQuoteDto | null>(null);
  const [choice, setChoice] = useState<HomeOption | null>(null);
  const [hold, setHold] = useState<{ holdId: string; expiresAt: string } | null>(null);
  const [payChoice, setPay] = useState<Pay>('CASH');
  const [promo, setPromo] = useState('');
  const [notes, setNotes] = useState('');
  const [ownProducts, setOwnProducts] = useState(false);
  const [alt, setAlt] = useState(false);
  const [child, setChild] = useState(false);
  const [guardian, setGuardian] = useState(false);
  const [agree, setAgree] = useState(false);
  const [key, setKey] = useState(() => newKey());
  const { act, busy, banner } = useAct();
  useEffect(() => {
    if (!hold) return;
    const id = setTimeout(() => setHold(null), Math.max(0, new Date(hold.expiresAt).getTime() - Date.now()));
    return () => clearTimeout(id);
  }, [hold]);

  if (!group) return <Page><Note text={tr('Your bag is empty.')} /><Btn kind="primary" label={tr('Choose a service')} onPress={() => navigation.navigate('HomeSearch')} /></Page>;

  const chosenAddress = newAddress ? null : (addressId ?? addresses?.[0]?.id ?? null);
  const ready = !!chosenAddress || addressReady(form);
  const kids = group.items.some((i) => i.serviceCode === 'kids-haircut');
  const forChild = child || kids;
  // A person who takes no UPI may be chosen after one who does.
  const pay: Pay = payChoice === 'DIRECT_UPI' && !choice?.upiVpa ? 'CASH' : payChoice;
  const reset = () => { setQuote(null); setChoice(null); setHold(null); };
  /** Anything that changes who can come, or when, also makes the listed times out of date. */
  const resetAll = () => { reset(); setSlots(null); setStartAt(null); };

  const base = () => {
    const pro = group.items.find((i) => i.professionalId)?.professionalId;
    const provider = group.items.find((i) => i.providerId)?.providerId;
    const any = anyOne && !pkg;
    const here = place.lat != null && place.lng != null && (!place.pincode || place.pincode === form.postalCode);
    return {
      ...(chosenAddress ? { addressId: chosenAddress } : { address: { ...addressBody(form), ...(here ? { lat: place.lat, lng: place.lng } : {}) } }),
      items: group.items.map((i) => ({ ...(any || !i.offeringId ? { serviceCode: i.serviceCode } : { offeringId: i.offeringId }), ...(i.variantCode && !any ? { variantCode: i.variantCode } : {}), quantity: i.quantity })),
      preference: any || (!pro && !provider) ? 'FASTEST' : pro && !pkg ? 'SPECIFIC_PROFESSIONAL' : 'SPECIFIC_PROVIDER',
      ...(any ? {} : pro && !pkg ? { professionalId: pro } : provider ? { providerId: provider } : {}),
      ...(promo.trim() ? { promoCode: promo.trim().toUpperCase() } : {}),
      ...(pkg ? { packageId: pkg } : {}),
    };
  };
  /** The exact person and time the customer picked, as a server quote. */
  const finalQuote = (o: HomeOption) => ({ ...base(), mode, ...(mode === 'SCHEDULED' ? { startAt } : {}), ...(pkg || anyOne ? {} : { preference: 'SPECIFIC_PROFESSIONAL', professionalId: o.professionalId, providerId: undefined }) });

  const loadSlots = () => act(async () => {
    resetAll();
    setSlots((await homeApi<{ slots: { startAt: string; available: number }[] }>('home/me/slots', 'POST', { date, quote: base() })).slots);
  }, '');
  const loadQuote = (at?: string) => act(async () => {
    reset();
    const r = await homeApi<HomeQuoteDto>('home/me/quote', 'POST', { ...base(), mode, ...(mode === 'SCHEDULED' ? { startAt: at } : {}) });
    if (!r.options.length) throw new PlainError(r.unavailable.map((u) => u.text).join('; ') || 'No one is available for this. Try another time or allow any eligible professional.');
    setQuote(r);
    if (r.options.length === 1) setChoice(r.options[0]);
  }, '');
  const pick = (o: HomeOption) => act(async () => {
    setChoice(o);
    setHold(null);
    if (mode === 'SCHEDULED' && !anyOne && !pkg) setHold(await homeApi<{ holdId: string; expiresAt: string }>('home/me/holds', 'POST', { quote: finalQuote(o) }));
  }, '');
  const confirm = (o: HomeOption) => act(async () => {
    try {
      const r = await homeApi<{ code: string }>('home/me/bookings', 'POST', {
        quote: finalQuote(o), ...(hold ? { holdId: hold.holdId } : {}), expectedTotalPaise: o.price.totalPaise, paymentMethod: pay, allowAlternatives: alt, ...(notes.trim() ? { notes: notes.trim() } : {}),
        productPreference: ownProducts ? 'CUSTOMER' : 'PROFESSIONAL', forChild, guardianConfirmed: guardian, acceptPolicies: true,
      }, key);
      if (!pkg) setBag(bag.filter((b) => !group.items.includes(b)));
      navigation.replace('HomeTracking', { code: r.code });
    } catch (e) {
      // With no answer at all (status 0) the same key is kept, so trying again can never book twice.
      if (e instanceof ApiError && e.status !== 0) setKey(newKey());
      if (e instanceof ApiError && e.code === 'HOME_PRICE_CHANGED') reset();
      throw e;
    }
  }, '');
  const quantity = (i: BagItem, by: number) => { setBag(i.quantity + by < 1 ? bag.filter((b) => b !== i) : bag.map((b) => (b === i ? { ...b, quantity: b.quantity + by } : b))); resetAll(); };

  const shown = (slots ?? []).filter((x) => part === 'all' || partOf(x.startAt) === part);
  const pays: [Pay, string][] = [['CASH', t('cash')], ...(choice?.upiVpa ? [['DIRECT_UPI', t('upi')] as [Pay, string]] : []), ['OTHER_OFFLINE', t('other')]];
  return (
    <Page>
      <Txt kind="h1">{t('bag')}</Txt>
      {groups.length > 1 && !pkg && <Note text={tr(`You chose services from ${groups.length} providers. Each is a separate appointment with its own time, price and payment; book them one by one. Nothing is split without you seeing it.`)} />}
      {pkg ? <Note text={tr(`Package · ${group.items.length} services`)} /> : groups.map((g) => (
        <Box key={g.key}>
          <Txt kind="strong">{tr(g.title)}</Txt>
          {g.items.map((i) => (
            <View key={`${i.offeringId ?? ''}${i.serviceCode}`} style={kit.gap}>
              <Txt>{tr(i.name)}</Txt>
              <Row>
                <Btn label="−" a11y={tr(`Fewer: ${i.name}`)} onPress={() => quantity(i, -1)} />
                <Txt>{i.quantity} {tr(i.quantity > 1 ? 'people' : 'person')}</Txt>
                <Btn label="+" a11y={tr(`More: ${i.name}`)} disabled={i.quantity >= 10} onPress={() => quantity(i, 1)} />
              </Row>
            </View>
          ))}
          {groups.length > 1 && (g.key === group.key ? <Row><Chip tone="ok" text={tr('Booking this')} /></Row> : <Btn label={tr('Book this one')} a11y={tr(`Book this one: ${g.title}`)} onPress={() => { setGroupKey(g.key); resetAll(); }} />)}
        </Box>
      ))}

      <Box>
        <Txt kind="h2">{t('address')}</Txt>
        {!addresses && <Loading error={addressError} retry={reloadAddresses} />}
        {addresses?.map((a) => <Check key={a.id} radio label={`${tr(a.label)}: ${a.house}, ${a.locality}`} checked={chosenAddress === a.id} onChange={() => { setAddressId(a.id); setNewAddress(false); resetAll(); }} />)}
        {!!addresses?.length && <Check radio label={tr('+ New')} checked={!chosenAddress} onChange={() => { setAddressId(null); setNewAddress(true); resetAll(); }} />}
        {addresses && !chosenAddress && (
          <>
            <AddressForm value={form} onChange={(a) => { setForm(a); resetAll(); }} />
            {addressReady(form) && <Btn label={t('save')} disabled={busy} onPress={() => void act(async () => { const a = await homeApi<Addr>('home/me/addresses', 'POST', addressBody(form)); reloadAddresses(); setAddressId(a.id); setNewAddress(false); }, 'Address saved')} />}
            <Txt kind="muted">{tr('Only the assigned professional sees the full address, and only until the visit ends.')}</Txt>
          </>
        )}
      </Box>

      <Box>
        <Row>
          {config?.flags.HOME_INSTANT_BOOKING_ENABLED && <Btn kind={mode === 'INSTANT' ? 'primary' : 'ghost'} label={`⚡ ${t('bookNow')}`} onPress={() => { setMode('INSTANT'); resetAll(); }} />}
          {config?.flags.HOME_SCHEDULED_BOOKING_ENABLED && <Btn kind={mode === 'SCHEDULED' ? 'primary' : 'ghost'} label={`🗓 ${t('schedule')}`} onPress={() => { setMode('SCHEDULED'); resetAll(); }} />}
        </Row>
        {!pkg && <Check label={tr('Any eligible professional (fastest available)')} checked={anyOne} onChange={(on) => { setAnyOne(on); resetAll(); }} />}
        <Input label={tr('Offer code (optional)')} value={promo} max={30} onChange={(v) => { setPromo(v); reset(); }} />
        {mode === 'SCHEDULED' ? (
          <>
            <DateField label={tr('Date')} value={date} min={istToday()} max={istPlus(21)} onChange={(d) => { setDate(d); resetAll(); }} />
            <Btn kind="primary" label={tr('Show times')} disabled={!ready || busy} onPress={() => void loadSlots()} />
            {slots && (
              <>
                <Row>{PARTS.map(([k, l]) => <Btn key={k} kind={part === k ? 'primary' : 'ghost'} label={tr(l)} onPress={() => setPart(k)} />)}</Row>
                {shown.length ? <Row>{shown.map((x) => <Btn key={x.startAt} kind={startAt === x.startAt ? 'primary' : 'ghost'} label={time(x.startAt)} disabled={busy} onPress={() => { setStartAt(x.startAt); void loadQuote(x.startAt); }} />)}</Row> : <Note text={tr('No free time. Try another day.')} />}
                <Txt kind="muted">{tr('Times are in India Standard Time and include travel and preparation.')}</Txt>
              </>
            )}
          </>
        ) : <Btn kind="primary" label={tr('See who can come now')} disabled={!ready || busy} onPress={() => void loadQuote()} />}
        {!ready && <Txt kind="muted">{tr('Fill in the service address first.')}</Txt>}
      </Box>
      {banner}
      {quote?.options.map((o) => {
        const mine = choice?.professionalId === o.professionalId;
        return (
          <Box key={o.professionalId}>
            <OptionHead o={o} />
            <Txt>{t('eta')}: {mode === 'INSTANT' ? etaText(o.eta.from, o.eta.to) : when(o.serviceStart)}{o.eta.approximate ? ` · ${t('approx')}` : ''}</Txt>
            <Row>{o.reasons.map((r) => <Chip key={r} text={tr(r)} />)}<Checked badges={o.badges} /></Row>
            {mine ? <PriceLines lines={o.price.lines} totalPaise={o.price.totalPaise} /> : <Btn label={tr('Choose')} a11y={tr(`Choose: ${o.professionalName}`)} disabled={busy} onPress={() => void pick(o)} />}
          </Box>
        );
      })}
      {choice && quote && (
        <Box>
          {hold && <Note tone="good" text={tr(`This time is held for you until ${time(hold.expiresAt)}.`)} />}
          <Txt>{tr(`${choice.paymentCollectedBy} collects the payment and ${choice.invoiceIssuedBy} issues the bill. FastQue does not process this money.`)}</Txt>
          {choice.items.filter((i) => i.safety || i.preparation || i.eligibility).map((i) => <Note key={i.name} text={`${tr(i.name)}: ${[i.preparation, i.eligibility, i.safety].filter(Boolean).map(tr).join(' ')}`} />)}
          <Txt kind="strong">{t('payment')}</Txt>
          {pays.map(([v, l]) => <Check key={v} radio label={l} checked={pay === v} onChange={() => setPay(v)} />)}
          <Input label={tr('Special instructions (optional)')} value={notes} max={500} onChange={setNotes} />
          {choice.items.every((i) => i.customerProducts) && <Check label={tr('I will provide approved products myself')} checked={ownProducts} onChange={setOwnProducts} />}
          {!anyOne && <Check label={t('alternatives')} checked={alt} onChange={setAlt} />}
          {kids ? <Note text={tr('This service is for a child.')} /> : <Check label={tr('This service is for a child')} checked={child} onChange={setChild} />}
          {forChild && <Check label={t('guardian')} checked={guardian} onChange={setGuardian} />}
          <Expand label={tr('Cancellation policy')}><Txt>{lang === 'hi' ? hiText(quote.policies.cancellationHi) : quote.policies.cancellation}</Txt><Txt>{tr(quote.policies.reService)}</Txt></Expand>
          <Check label={t('policies')} checked={agree} onChange={setAgree} />
          <Txt kind="muted">{t('notConfirmed')}</Txt>
          <Split><Txt kind="strong">{t('total')}</Txt><Txt kind="big">{money(choice.price.totalPaise)}</Txt></Split>
          <Btn kind="primary" label={t('confirm')} disabled={busy || !agree || (forChild && !guardian)} onPress={() => void confirm(choice)} />
        </Box>
      )}
    </Page>
  );
}
