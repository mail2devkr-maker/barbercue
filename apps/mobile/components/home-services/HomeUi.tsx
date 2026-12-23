import { useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { askHere } from '../../lib/here';
import { errorText, hasPlace, money, useBag, useLang, usePlace, type HomeCard, type HomeOption } from '../../lib/home';
import { radius, space } from '../../lib/theme';
import { base, Box, Btn, Chip, Input, Loading as Spinner, Note, Row, Split, TopNote, Txt } from '../owner/kit';

export const words = (v: string) => v.toLowerCase().replace(/_/g, ' ');
export const PIN = /^[1-9]\d{5}$/;

export function KindBadge({ kind, label }: { kind: string; label: string }) {
  const { tr } = useLang();
  return <Chip tone={kind === 'SALON_MANAGED' ? 'hot' : 'plain'} text={tr(label)} />;
}
export function Checked({ badges }: { badges: { label: string }[] }) {
  const { tr } = useLang();
  return <>{badges.map((b) => <Chip key={b.label} tone="ok" text={`✓ ${tr(b.label)}`} />)}</>;
}
export const ratingText = (rating: number | null, count: number) => (count > 0 && rating ? `★ ${rating.toFixed(1)} (${count})` : 'No reviews yet');

export function Person({ name, url, children }: { name: string; url: string | null; children?: ReactNode }) {
  return (
    <View style={s.person}>
      {url ? <Image source={{ uri: url }} style={s.avatar} accessibilityIgnoresInvertColors /> : <Txt kind="big">{name.slice(0, 1).toUpperCase()}</Txt>}
      <View style={base.grow}><Txt kind="strong">{name}</Txt>{children}</View>
    </View>
  );
}
export function ProfessionalCard({ c, onOpen, children }: { c: HomeCard; onOpen: () => void; children?: ReactNode }) {
  const { tr } = useLang();
  return (
    <Box>
      <Person name={c.name} url={c.photoUrl}><Txt kind="muted">{tr(ratingText(c.rating, c.reviewCount))}</Txt></Person>
      {c.fromPaise != null && <Txt kind="strong">{tr(`from ${money(c.fromPaise)}`)}</Txt>}
      <Row><KindBadge kind={c.kind} label={c.label} /><Checked badges={c.badges.slice(0, 2)} /></Row>
      <Txt kind="muted">{tr(`${[c.locality, c.city].filter(Boolean).join(', ')} · ${c.completedServices} completed · ${c.online ? 'Online now' : 'Book for later'}`)}</Txt>
      <Txt kind="muted">{c.services.slice(0, 4).map((x) => tr(x.name)).join(' · ')}</Txt>
      {children}
      <Btn kind="primary" label={tr('See services and prices')} a11y={tr(`See services and prices: ${c.name}`)} onPress={onOpen} />
    </Box>
  );
}
export function PriceLines({ lines, totalPaise }: { lines: { label: string; paise: number }[]; totalPaise: number }) {
  const { t, tr } = useLang();
  return (
    <View style={s.lines}>
      {lines.map((l, i) => <Split key={i}><View style={base.grow}><Txt>{tr(l.label)}</Txt></View><Txt>{l.paise < 0 ? `− ${money(-l.paise)}` : money(l.paise)}</Txt></Split>)}
      <Split><Txt kind="strong">{t('total')}</Txt><Txt kind="strong">{money(totalPaise)}</Txt></Split>
    </View>
  );
}
export function OptionHead({ o }: { o: HomeOption }) {
  const { tr } = useLang();
  return (
    <>
      <Person name={o.professionalName} url={o.photoUrl}><Txt kind="muted">{tr(ratingText(o.rating, o.reviewCount))}</Txt></Person>
      <Split><KindBadge kind={o.kind} label={o.label} /><Txt kind="big">{money(o.price.totalPaise)}</Txt></Split>
    </>
  );
}

/** PIN code first; the phone's location only on tap, with the phone's own permission question. */
export function PlacePicker() {
  const { t, tr } = useLang();
  const [place, setPlace] = usePlace();
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const save = () => {
    if (!PIN.test(pin)) { setMsg('Enter a 6-digit PIN code.'); return; }
    setPlace({ pincode: pin });
    setPin('');
    setMsg(null);
  };
  const locate = async () => {
    const at = await askHere(6);
    if (!at) { setMsg('Location permission was not given. You can enter your PIN code instead.'); return; }
    // The phone's position replaces a typed PIN: together they could name two different places.
    setPlace(at);
    setMsg(null);
  };
  return (
    <Box>
      <Input label={`${t('where')} ${t('pincode')}`} value={pin} keyboard="number-pad" max={6} placeholder={place.pincode ?? t('pincode')} onChange={(v) => setPin(v.replace(/\D/g, ''))} />
      <Row><Btn kind="primary" label={t('setPlace')} onPress={save} /><Btn label={`📍 ${t('useLocation')}`} onPress={() => void locate()} /></Row>
      {hasPlace(place) && <Txt kind="muted">✓ {tr(place.pincode ? `PIN ${place.pincode}` : 'Your location')}</Txt>}
      {msg && <Note tone="bad" text={tr(msg)} />}
    </Box>
  );
}

export function BagBar({ onContinue }: { onContinue: () => void }) {
  const { t, tr } = useLang();
  const [bag] = useBag();
  if (!bag.length) return null;
  const groups = new Set(bag.map((b) => b.professionalId ?? b.providerId ?? 'any')).size;
  return (
    <View style={s.bar}>
      <Box>
        <Txt kind="strong">{t('bag')}: {bag.reduce((n, b) => n + b.quantity, 0)}{tr(groups > 1 ? ` · ${groups} separate appointments` : '')}</Txt>
        <Btn kind="primary" label={t('continue')} onPress={onContinue} />
      </Box>
    </View>
  );
}

type Msg = { ok: boolean; text: string } | null;
/** Runs an action once at a time and shows its result. */
export function useAct(reload?: () => void) {
  const { tr } = useLang();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  async function act(fn: () => Promise<unknown>, okText = 'Done'): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg(okText ? { ok: true, text: okText } : null);
      reload?.();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return { act, busy, banner: <TopNote tone={msg?.ok ? 'good' : 'bad'} text={tr(msg?.text)} /> };
}
export function Loading({ error, retry }: { error?: string | null; retry?: () => void }) {
  const { tr } = useLang();
  return error ? <Box><Note tone="bad" text={tr(error)} />{retry && <Btn label={tr('Try again')} onPress={retry} />}</Box> : <Spinner />;
}

const s = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  avatar: { width: 52, height: 52, borderRadius: radius.pill },
  lines: { gap: space[1] },
  bar: { paddingHorizontal: space[4], paddingVertical: space[2] },
});
