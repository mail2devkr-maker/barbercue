import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { TIP_QUICK_MESSAGES, TIP_STATUS_LABEL, TipErrorCode, formatTip, rupeesToPaise, splitTip, type TipCreateOrderInput, type TipOrderCreatedDto, type TipOrderDto, type TipPersonDto, type TipSplitMode, type TipVisitDto } from '@barbercue/shared';
import { Box, Btn, Check, Facts, Input, Loading, Note, Row, Txt, base } from '../../components/owner/kit';
import { QrMatrixView } from '../../components/owner/QrMatrixView';
import { Screen } from '../../components/ui';
import { apiFetch, ApiError } from '../../lib/api';
import { newIdempotencyKey } from '../../lib/idempotency';
import { sendTo, tipError, useTipWords } from '../../lib/tips';
import type { AccountStackParamList } from '../../navigation/types';

/** A tapped amount (0 = "No tip") or typed rupees; null means nothing chosen, and nothing is preselected. */
type Choice = { paise: number } | { typed: string } | null;
const paiseOf = (c: Choice): number | null => (c === null ? 0 : 'paise' in c ? c.paise : c.typed.trim() === '' ? 0 : rupeesToPaise(c.typed));
const PAID = ['CONFIRMED', 'PARTIALLY_REFUNDED'];
const NOT_PAID = ['FAILED', 'EXPIRED', 'CANCELLED'];

/** The app's tipping screen. Payments open on FastQue's secure web page; "paid" is only ever the server's answer. */
export default function TipScreen({ route, navigation }: NativeStackScreenProps<AccountStackParamList, 'Tip'>) {
  const { t, w, pick } = useTipWords();
  const source = JSON.stringify(route.params);
  const [visit, setVisit] = useState<TipVisitDto | null>(null);
  const [mode, setMode] = useState<TipSplitMode>('INDIVIDUAL');
  const [amounts, setAmounts] = useState<Record<string, Choice>>({});
  const [total, setTotal] = useState<Choice>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [payBill, setPayBill] = useState(false);
  const [order, setOrder] = useState<TipOrderDto | null>(null);
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState<'PROVIDER' | 'DIRECT_UPI' | null>(null);
  const [declined, setDeclined] = useState(false);
  const key = useRef(newIdempotencyKey());

  const load = useCallback(() => {
    setError(null);
    return apiFetch<TipVisitDto>(`tips/me/visit?${new URLSearchParams(JSON.parse(source) as Record<string, string>)}`).then(setVisit, (e) => setError(tipError(e, w)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a language change needs no reload
  }, [source]);
  useEffect(() => { void load(); }, [load]);

  const orderId = order && !PAID.includes(order.status) ? order.id : null;
  const check = useCallback(() => (orderId ? apiFetch<TipOrderDto>(`tips/me/orders/${orderId}`).then(setOrder, () => undefined) : Promise.resolve()), [orderId]);
  // Coming back from the payment page or a UPI app: ask the server what happened.
  useEffect(() => {
    if (!orderId) return undefined;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void check(); });
    return () => sub.remove();
  }, [orderId, check]);

  const attempt = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(tipError(e, w));
    } finally {
      setBusy(false);
    }
  };
  const openPayment = async (o: TipOrderDto) => {
    const { url } = await sendTo<{ url: string }>('POST', `tips/me/orders/${o.id}/web-pay`);
    await Linking.openURL(url);
  };
  const startOver = () => {
    setOrder(null);
    setAmounts({});
    setTotal(null);
    setChosen([]);
    setMessage('');
    setPayBill(false);
    setAgain(null);
    setDeclined(false);
    void load();
  };

  if (!visit) return <Screen contentStyle={base.page} edges={['bottom']}>{error ? <><Note text={error} tone="bad" /><Btn label={t('retry')} onPress={() => void load()} /></> : <Loading />}</Screen>;

  if (declined) return <Screen contentStyle={base.page} edges={['bottom']}><Box><Txt kind="strong">{t('noTipDone')}</Txt><Btn label={w('Close', 'बंद करें')} onPress={() => navigation.goBack()} /></Box></Screen>;

  if (order) {
    const paid = PAID.includes(order.status);
    const failed = NOT_PAID.includes(order.status);
    const facts: [string, string][] = [...(order.billPaise > 0 ? [[t('service'), formatTip(order.billPaise)] as [string, string]] : []), ...order.allocations.map((a) => [a.staffName, formatTip(a.amountPaise)] as [string, string]), [t(paid ? 'paid' : 'pay'), formatTip(order.totalPaise + order.billPaise)]];
    const waitingUpi = order.method === 'DIRECT_UPI' && !!order.upiUri && !failed && order.status !== 'UNVERIFIED';
    return (
      <Screen contentStyle={base.page} edges={['bottom']}>
        <Box>
          <Txt kind="h2">{paid || order.status === 'UNVERIFIED' ? t('thanks') : failed ? t('failed') : waitingUpi ? t('scanOrOpen') : t('stillChecking')}</Txt>
          {paid && <Note tone="good" text={t('confirmed')} />}
          {order.status === 'UNVERIFIED' && <Note text={t('reported')} />}
          <Facts rows={facts} />
          <Txt kind="muted">{`${order.reference} · ${pick(TIP_STATUS_LABEL[order.status])}`}</Txt>
          {waitingUpi && (
            <>
              <QrMatrixView value={order.upiUri!} label={`UPI ${formatTip(order.totalPaise)}`} size={210} />
              <Btn kind="primary" label={t('openUpi')} onPress={() => void Linking.openURL(order.upiUri!).catch(() => setError(w('No UPI app was found on this phone.', 'इस फ़ोन पर कोई UPI ऐप नहीं मिला।')))} />
              <Note text={t('directNote')} />
              <Input label={t('utr')} value={utr} onChange={setUtr} max={30} />
              <Btn label={t('iPaid')} disabled={busy} onPress={() => void attempt(async () => setOrder(await sendTo<TipOrderDto>('POST', `tips/me/orders/${order.id}/report`, utr.trim() ? { utr: utr.trim() } : {})))} />
            </>
          )}
          {order.method === 'PROVIDER' && !paid && (
            <>
              <Btn kind="primary" label={failed ? t('retry') : w('Open the payment page', 'पेमेंट पेज खोलें')} disabled={busy} onPress={() => void attempt(() => openPayment(order))} />
              <Btn label={t('checkAgain')} disabled={busy} onPress={() => void attempt(check)} />
            </>
          )}
          {error && <Note tone="bad" text={error} />}
          {paid || order.status === 'UNVERIFIED' ? (
            <Row><Btn label={t('myTips')} onPress={() => navigation.navigate('TipsGiven')} /><Btn label={t('another')} onPress={startOver} /></Row>
          ) : (
            <Btn label={t('cancel')} disabled={busy} onPress={() => void attempt(async () => { await sendTo('POST', `tips/me/orders/${order.id}/cancel`, {}); startOver(); })} />
          )}
        </Box>
      </Screen>
    );
  }

  const ready = visit.people.filter((p) => p.canReceive);
  const range = { min: formatTip(visit.minPaise), max: formatTip(visit.maxPaise) };
  const okAmount = (p: number | null) => p !== null && (p === 0 || (p >= visit.minPaise && p <= visit.maxPaise));
  const shared = mode !== 'INDIVIDUAL' && ready.length > 1;
  const totalPaise = paiseOf(total);
  const picked = ready.filter((p) => chosen.includes(p.staffId));
  // A shared total is previewed with the same rule the server uses.
  const parts: Array<{ person: TipPersonDto; paise: number }> = shared
    ? totalPaise && picked.length ? splitTip(totalPaise, picked, mode as 'EQUAL' | 'BY_SERVICE_VALUE').map((x) => ({ person: picked.find((p) => p.staffId === x.staffId)!, paise: x.amountPaise })) : []
    : ready.map((person) => ({ person, paise: paiseOf(amounts[person.staffId] ?? null) ?? 0 })).filter((x) => x.paise > 0);
  const valid = shared ? totalPaise !== null && parts.every((p) => okAmount(p.paise)) : ready.every((p) => okAmount(paiseOf(amounts[p.staffId] ?? null)));
  const tip = parts.reduce((a, p) => a + p.paise, 0);
  const tracked = parts.length > 0 && parts.every((p) => p.person.methods.includes('PROVIDER'));
  const direct = parts.length === 1 && parts[0].person.methods.includes('DIRECT_UPI');
  const bill = payBill && tracked ? visit.bill?.duePaise ?? 0 : 0;
  const allNo = !shared && ready.length > 0 && ready.every((p) => { const c = amounts[p.staffId]; return !!c && 'paise' in c && c.paise === 0; });

  const send = async (method: 'PROVIDER' | 'DIRECT_UPI', additional = false) => {
    setBusy(true);
    setError(null);
    setAgain(null);
    const input: Partial<TipCreateOrderInput> = {
      method,
      ...(shared ? { splitMode: mode, totalPaise: tip, staffIds: parts.map((p) => p.person.staffId) } : { splitMode: 'INDIVIDUAL', allocations: parts.map((p) => ({ staffId: p.person.staffId, amountPaise: p.paise })) }),
      ...(message.trim() ? { message: message.trim() } : {}),
      anonymous,
      additional,
      includeBill: method === 'PROVIDER' && bill > 0,
    };
    try {
      const created = await sendTo<TipOrderCreatedDto>('POST', 'tips/me/orders', { source: route.params, channel: visit.bill ? 'CHECKOUT' : 'DASHBOARD', tip: input }, { 'Idempotency-Key': key.current });
      key.current = newIdempotencyKey();
      setOrder(created.order);
      if (method === 'PROVIDER' && !PAID.includes(created.order.status)) await openPayment(created.order);
    } catch (e) {
      // The key is kept after a lost connection, so pressing again cannot make a second tip.
      if (e instanceof ApiError && e.status > 0 && e.status < 500) key.current = newIdempotencyKey();
      if (e instanceof ApiError && e.code === TipErrorCode.DUPLICATE) setAgain(method);
      else setError(tipError(e, w));
    } finally {
      setBusy(false);
    }
  };

  const amountButtons = (label: string, value: Choice, onChange: (c: Choice) => void, bad: boolean) => {
    const on = (p: number) => !!value && 'paise' in value && value.paise === p;
    const typing = !!value && 'typed' in value;
    const btn = (text: string, active: boolean, next: Choice) => <Btn key={text} label={text} a11y={`${label}: ${text}${active ? ` (${w('chosen', 'चुना हुआ')})` : ''}`} kind={active ? 'primary' : 'ghost'} onPress={() => onChange(active ? null : next)} />;
    return (
      <>
        <Row>
          {visit.suggestedPaise.map((p) => btn(formatTip(p), on(p), { paise: p }))}
          {btn(t('custom'), typing, { typed: '' })}
          {btn(t('noTip'), on(0), { paise: 0 })}
        </Row>
        {typing && <Input label={`${t('customFor')} ${label}`} value={value.typed} onChange={(typed) => onChange({ typed })} keyboard="decimal-pad" placeholder="₹" max={9} />}
        {bad && <Note tone="bad" text={t('amountRange', range)} />}
      </>
    );
  };

  return (
    <Screen contentStyle={base.page} edges={['bottom']}>
      <Txt kind="h1">{t('title')}</Txt>
      <Txt kind="muted">{`${visit.salonName} · ${new Date(visit.completedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}</Txt>
      <Txt kind="muted">{t('optional')}</Txt>
      {visit.testMode && <Note text={t('testMode')} />}
      {visit.unavailableReason ? <Note text={visit.unavailableReason} /> : ready.length === 0 && <Note text={t('nobody')} />}
      {ready.length > 1 && (
        <Row>
          {([['INDIVIDUAL', 'individually'], ['EQUAL', 'equally'], ['BY_SERVICE_VALUE', 'byService']] as const).map(([m, k]) => <Btn key={m} label={t(k)} kind={mode === m ? 'primary' : 'ghost'} onPress={() => setMode(m)} />)}
        </Row>
      )}
      {shared && <Box><Txt kind="strong">{t('totalTip')}</Txt>{amountButtons(t('totalTip'), total, setTotal, totalPaise === null || parts.some((p) => !okAmount(p.paise)))}</Box>}
      {ready.map((p) => (
        <Box key={p.staffId}>
          <Txt kind="strong">{p.name}</Txt>
          <Txt kind="muted">{p.services.join(', ')}</Txt>
          {p.alreadyTippedPaise > 0 && <Txt kind="muted">{`${t('alreadyTipped')}: ${formatTip(p.alreadyTippedPaise)}`}</Txt>}
          {shared ? (
            <Check label={`${t('tip')}${parts.some((x) => x.person === p) ? `: ${formatTip(parts.find((x) => x.person === p)!.paise)}` : ''}`} checked={chosen.includes(p.staffId)} onChange={(v) => setChosen((cur) => (v ? [...cur, p.staffId] : cur.filter((x) => x !== p.staffId)))} />
          ) : (
            amountButtons(p.name, amounts[p.staffId] ?? null, (c) => setAmounts((cur) => ({ ...cur, [p.staffId]: c })), !okAmount(paiseOf(amounts[p.staffId] ?? null)))
          )}
        </Box>
      ))}
      {tip > 0 && (
        <>
          <Box>
            <Row>{TIP_QUICK_MESSAGES.map((m) => <Btn key={m.en} label={pick(m)} kind={message === pick(m) ? 'primary' : 'ghost'} onPress={() => setMessage(message === pick(m) ? '' : pick(m))} />)}</Row>
            <Input label={t('message')} value={message} onChange={setMessage} multiline max={200} />
            <Check label={t('anonymous')} checked={anonymous} onChange={setAnonymous} />
            {visit.bill && tracked && <Check label={`${t('payBill')} (${formatTip(visit.bill.duePaise)})`} checked={payBill} onChange={setPayBill} />}
          </Box>
          <Box>
            <Txt kind="strong">{t('whoGets')}</Txt>
            <Facts rows={[...(bill ? [[`${t('service')}: ${visit.salonName}`, formatTip(bill)] as [string, string]] : []), ...parts.map((p) => [`${t('tip')}: ${p.person.name}`, formatTip(p.paise)] as [string, string]), [t('pay'), formatTip(tip + bill)]]} />
            {tracked && <Txt kind="muted">{`${bill ? '' : `${t('separateNote')} `}${t('feeNote')} ${w('The secure payment page opens in your browser.', 'सुरक्षित पेमेंट पेज आपके ब्राउज़र में खुलेगा।')}`}</Txt>}
            {tracked && <Btn kind="primary" label={`${bill ? t('payNow') : t('sendTip')} ${formatTip(tip + bill)}`} disabled={!valid || busy} onPress={() => void send('PROVIDER')} />}
            {direct && <><Btn kind={tracked ? 'ghost' : 'primary'} label={t('directUpi')} disabled={!valid || busy} onPress={() => void send('DIRECT_UPI')} /><Txt kind="muted">{t('directNote')}</Txt></>}
            {!tracked && !direct && <Note text={t('oneAtATime')} />}
          </Box>
        </>
      )}
      {again && <Box><Txt>{t('duplicate')}</Txt><Row><Btn kind="primary" label={t('yesAnother')} onPress={() => void send(again, true)} /><Btn label={t('cancel')} onPress={() => setAgain(null)} /></Row></Box>}
      {error && <Note tone="bad" text={error} />}
      {allNo && <Btn label={t('noTip')} onPress={() => setDeclined(true)} />}
    </Screen>
  );
}
