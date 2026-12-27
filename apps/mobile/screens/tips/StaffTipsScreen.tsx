import { useCallback, useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { TIP_CHANNEL_LABEL, TIP_PAYMENT_STATUSES, TIP_SETTLEMENT_LABEL, TIP_STATUS_LABEL, formatTip, rupeesToPaise, type TipCashDto, type TipDestinationDto, type TipDestinationInput, type TipMoneyRow, type TipStaffAccountDto, type TipStaffDashboardDto, type TipStaffRowDto } from '@barbercue/shared';
import { Box, Btn, Check, Chip, DateField, Facts, Input, Loading, Note, Row, Select, Split, Tabs, Tiles, Txt, base, dayText, istToday } from '../../components/owner/kit';
import { QrMatrixView } from '../../components/owner/QrMatrixView';
import { EmptyState, Screen } from '../../components/ui';
import { apiFetch, apiUploadImage } from '../../lib/api';
import { prepareImageUpload } from '../../lib/image-upload';
import { useSalon } from '../../lib/salon-context';
import { sendTo, shareQrPicture, shareTipFile, tipError, useTipWords } from '../../lib/tips';
import { Dispute, whenText, type MyDispute } from './TipsGivenScreen';

type Tab = 'earnings' | 'history' | 'account' | 'cash';

/** My Tips: only the signed-in person's own tips; the server decides whose they are. */
export default function StaffTipsScreen() {
  const { w } = useTipWords();
  const { selectedSalonId } = useSalon();
  const [tab, setTab] = useState<Tab>('earnings');
  if (!selectedSalonId) return <Screen contentStyle={base.page} edges={['bottom']}><EmptyState title={w('Select a shop', 'दुकान चुनें')} /></Screen>;
  const root = `tips/staff/${selectedSalonId}`;
  return (
    <Screen contentStyle={base.page} edges={['bottom']} topKey={tab}>
      <Tabs label={w('My Tips', 'मेरी टिप')} value={tab} onChange={setTab} tabs={[{ id: 'earnings', label: w('Earnings', 'कमाई') }, { id: 'history', label: w('All tips', 'सारी टिप') }, { id: 'account', label: w('Payment account', 'पेमेंट खाता') }, { id: 'cash', label: w('Cash notes', 'नकद के नोट') }]} />
      {tab === 'earnings' && <Earnings key={root} root={root} onAccount={() => setTab('account')} />}
      {tab === 'history' && <History key={root} root={root} />}
      {tab === 'account' && <Account key={root} root={root} />}
      {tab === 'cash' && <Cash key={root} root={root} />}
    </Screen>
  );
}

export function useTipLoad<T>(path: string) {
  const { w } = useTipWords();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);
  const reload = useCallback(() => apiFetch<T>(path).then((d) => { setData(d); setError(null); }, (e) => setError(tipError(e, w))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a language change needs no reload
    [path]);
  useEffect(() => { void reload(); }, [reload]);
  /** One action at a time, then the newest state from the server. */
  const act = async (fn: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      if (done) setNote({ text: done, tone: 'good' });
      await reload();
      return true;
    } catch (e) {
      setNote({ text: tipError(e, w), tone: 'bad' });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { data, error, busy, note, act, reload };
}

function Earnings({ root, onAccount }: { root: string; onAccount: () => void }) {
  const { w, hi } = useTipWords();
  const { data: d, error } = useTipLoad<TipStaffDashboardDto>(`${root}/dashboard`);
  const account = useTipLoad<TipStaffAccountDto>(`${root}/account`);
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  if (error) return <Note tone="bad" text={error} />;
  if (!d) return <Loading />;
  const row = (label: string, r: TipMoneyRow): [string, string] => [label, `${formatTip(r.paise)} · ${r.count}`];
  const a = account.data;
  const points = d[period].filter((p) => p.paise > 0);
  return (
    <>
      {a && (!a.enabled || !a.active) && <Box><Txt>{a.active ? w('Tips are switched off for you.', 'आपके लिए टिप बंद है।') : w('Add your UPI account to receive digital tips.', 'डिजिटल टिप पाने के लिए अपना UPI खाता जोड़ें।')}</Txt><Btn kind="primary" label={w('Open payment account', 'पेमेंट खाता खोलें')} onPress={onAccount} /></Box>}
      <Tiles items={[[w('Today', 'आज'), formatTip(d.today.paise)], [w('Yesterday', 'कल'), formatTip(d.yesterday.paise)], [w('This week', 'इस हफ़्ते'), formatTip(d.week.paise)], [w('This month', 'इस महीने'), formatTip(d.month.paise)], [w('All time', 'अब तक'), formatTip(d.lifetime.paise)], [w('Customers who tipped', 'टिप देने वाले ग्राहक'), d.customers], [w('Average tip', 'औसत टिप'), formatTip(d.averagePaise)], [w('Highest tip', 'सबसे बड़ी टिप'), formatTip(d.highestPaise)]]} />
      <Box>
        <Txt kind="strong">{w('Where your confirmed tips are', 'आपकी पक्की टिप कहाँ है')}</Txt>
        <Facts rows={[row(w('Confirmed', 'पक्की'), d.lifetime), row(w('In your account', 'आपके खाते में'), d.settled), row(w('On the way to you', 'आपके पास आ रही है'), d.pendingSettlement), row(w('Could not be sent yet', 'अभी भेजी नहीं जा सकी'), d.settlementFailed)]} />
      </Box>
      <Box>
        <Txt kind="strong">{w('Tip trend', 'टिप का ग्राफ़')}</Txt>
        <Tabs label={w('Period', 'अवधि')} value={period} onChange={setPeriod} tabs={[{ id: 'daily', label: w('Daily', 'रोज़') }, { id: 'weekly', label: w('Weekly', 'हफ़्ते') }, { id: 'monthly', label: w('Monthly', 'महीने') }]} />
        {points.length ? <Facts rows={points.slice(-12).reverse().map((p) => [dayText(p.date, hi), formatTip(p.paise)])} /> : <Txt kind="muted">{w('No confirmed tips in this period', 'इस अवधि में कोई पक्की टिप नहीं')}</Txt>}
      </Box>
      <Box>
        <Txt kind="strong">{w('Not counted as earnings', 'कमाई में नहीं गिनी गई')}</Txt>
        <Facts rows={[row(w('Customer still paying', 'ग्राहक पेमेंट कर रहा है'), d.pendingPayments), row(w('Payment failed', 'पेमेंट नहीं हुआ'), d.failed), row(w('Returned or reversed', 'लौटाई या वापस ली गई'), d.reversed), row(w('Direct UPI, not verified', 'सीधे UPI से, जाँची नहीं गई'), d.unverified), row(w('Cash you noted', 'आपका लिखा नकद'), d.cash)]} />
      </Box>
    </>
  );
}

function History({ root }: { root: string }) {
  const { t, w, pick } = useTipWords();
  const [f, setF] = useState({ from: '', to: '', status: '' });
  const [more, setMore] = useState<{ key: string; items: TipStaffRowDto[]; next: string | null } | null>(null);
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error, note, busy, act } = useTipLoad<{ items: TipStaffRowDto[]; nextCursor: string | null }>(`${root}/transactions?${q}`);
  const disputes = useTipLoad<MyDispute[]>('tips/me/disputes');
  const extra = more?.key === q ? more : null;
  const items = [...(data?.items ?? []), ...(extra?.items ?? [])];
  const next = extra ? extra.next : data?.nextCursor;
  return (
    <>
      <Box>
        <DateField label={w('From', 'से')} value={f.from} onChange={(from) => setF({ ...f, from })} max={istToday()} optional />
        <DateField label={w('To', 'तक')} value={f.to} onChange={(to) => setF({ ...f, to })} max={istToday()} optional />
        <Select label={w('Status', 'स्थिति')} value={f.status} onChange={(status) => setF({ ...f, status })} options={[{ id: '', label: w('All', 'सभी') }, ...TIP_PAYMENT_STATUSES.map((x) => ({ id: x, label: pick(TIP_STATUS_LABEL[x]) }))]} />
        <Row>
          <Btn label={w('PDF statement', 'PDF स्टेटमेंट')} disabled={busy} onPress={() => void act(() => shareTipFile(`${root}/statement.pdf?${q}`, 'my-tips.pdf', 'application/pdf'))} />
          <Btn label="CSV" disabled={busy} onPress={() => void act(() => shareTipFile(`${root}/statement.csv?${q}`, 'my-tips.csv', 'text/csv'))} />
        </Row>
      </Box>
      {note && <Note {...note} />}
      {error && <Note tone="bad" text={error} />}
      {!data && !error && <Loading />}
      {data && items.length === 0 && <EmptyState title={w('No tips found', 'कोई टिप नहीं मिली')} />}
      {items.map((r) => (
        <Box key={r.id}>
          <Split><Txt kind="strong">{formatTip(r.amountPaise)}</Txt><Chip text={pick(TIP_STATUS_LABEL[r.paymentStatus])} tone={r.paymentStatus === 'CONFIRMED' ? 'ok' : r.paymentStatus === 'FAILED' ? 'hot' : 'plain'} /></Split>
          {r.confirmedAt && <Txt kind="muted">{pick(TIP_SETTLEMENT_LABEL[r.settlementStatus])}</Txt>}
          {r.confirmedAt && r.netPaise !== r.amountPaise && <Txt kind="muted">{`${w('Counts as earned', 'कमाई में गिनी गई')}: ${formatTip(r.netPaise)}`}</Txt>}
          <Txt kind="muted">{`${whenText(r.confirmedAt ?? r.createdAt)} · ${r.services.join(', ')} · ${r.salonName}`}</Txt>
          <Txt kind="muted">{[r.reference, TIP_CHANNEL_LABEL[r.channel], r.invoiceNumber, r.paymentReference, r.utr && `UTR ${r.utr}`].filter(Boolean).join(' · ')}</Txt>
          {r.customerName && <Txt kind="muted">{r.customerName}</Txt>}
          {r.message && <Txt>{`“${r.message}”`}</Txt>}
          {r.paymentStatus === 'UNVERIFIED' && (
            <>
              <Txt kind="muted">{w('Did this reach your UPI? Your answer is only a note for you.', 'क्या यह आपके UPI में आई? आपका जवाब सिर्फ़ आपके लिए एक नोट है।')}</Txt>
              <Row>{([true, false] as const).map((v) => <Btn key={String(v)} label={v ? w('Yes', 'हाँ') : w('No', 'नहीं')} kind={r.staffAcknowledged === v ? 'primary' : 'ghost'} disabled={busy} onPress={() => void act(() => sendTo('POST', `${root}/transactions/${r.id}/acknowledge`, { received: v }))} />)}</Row>
            </>
          )}
          {(r.confirmedAt || r.paymentStatus === 'UNVERIFIED') && <Dispute path={`${root}/transactions/${r.id}/disputes`} current={disputes.data?.find((d) => d.allocationId === r.id)} onDone={() => void disputes.reload()} />}
        </Box>
      ))}
      {next && <Btn label={w('Load more', 'और दिखाएँ')} disabled={busy} onPress={() => void act(async () => { const p = await apiFetch<{ items: TipStaffRowDto[]; nextCursor: string | null }>(`${root}/transactions?${q}&cursor=${next}`); setMore({ key: q, items: [...(extra?.items ?? []), ...p.items], next: p.nextCursor }); })} />}
      {disputes.note && <Note {...disputes.note} />}
      <Txt kind="muted">{t('feeNote')}</Txt>
    </>
  );
}

function Destination({ d }: { d: TipDestinationDto }) {
  const { w } = useTipWords();
  const label = { PENDING: w('FastQue is checking', 'FastQue जाँच रहा है'), VERIFIED: w('Verified', 'जाँचा हुआ'), REJECTED: w('Not accepted', 'स्वीकार नहीं हुआ'), DISABLED: w('Switched off', 'बंद किया गया'), VERIFICATION_REQUIRED: w('Needs a new check', 'फिर से जाँच चाहिए') }[d.status];
  return (
    <>
      <Split><Txt kind="strong">{d.holderName}</Txt><Chip text={label} tone={d.status === 'VERIFIED' ? 'ok' : d.status === 'REJECTED' || d.status === 'DISABLED' ? 'hot' : 'plain'} /></Split>
      <Txt kind="muted">{d.vpaMasked}</Txt>
      {d.reviewNote && <Txt kind="muted">{d.reviewNote}</Txt>}
      {d.status === 'VERIFIED' && !d.providerLinked && <Txt kind="muted">{w('Direct UPI only. Tips paid through FastQue start when the payment provider has approved this account.', 'अभी सिर्फ़ सीधे UPI। पेमेंट कंपनी के इस खाते को मंज़ूरी देने पर FastQue से दी गई टिप शुरू होगी।')}</Txt>}
    </>
  );
}

function Account({ root }: { root: string }) {
  const { w } = useTipWords();
  const { data: a, error, busy, note, act } = useTipLoad<TipStaffAccountDto>(`${root}/account`);
  const [form, setForm] = useState<TipDestinationInput>({ holderName: '', vpa: '' });
  const [agree, setAgree] = useState(false);
  const [qr, setQr] = useState<{ upiUri: string; holderName: string } | null>(null);
  if (error) return <Note tone="bad" text={error} />;
  if (!a) return <Loading />;
  const readQr = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled || !picked.assets[0]) return;
    await act(async () => {
      const file = await prepareImageUpload(picked.assets[0], 'my-upi-qr.jpg');
      try {
        setForm(await apiUploadImage<TipDestinationInput>(`${root}/account/read-qr`, file));
      } finally {
        await file.cleanup();
      }
    }, w('We read your QR. Please check the name and UPI ID.', 'हमने आपका QR पढ़ लिया। नाम और UPI ID जाँच लें।'));
  };
  const own = a.waiting;
  return (
    <>
      {note && <Note {...note} />}
      <Box>
        {!a.salonEnabled && <Note text={w('Your salon does not take digital tips yet. You can still set up your account.', 'आपका सैलून अभी डिजिटल टिप नहीं लेता। आप फिर भी अपना खाता जोड़ सकते हैं।')} />}
        <Check label={w('Customers may tip me through FastQue', 'ग्राहक मुझे FastQue से टिप दे सकते हैं')} checked={a.enabled} onChange={(enabled) => void act(() => sendTo('PUT', `${root}/account`, { enabled }), w('Saved.', 'सेव हो गया।'))} />
        <Check label={w('Show my photo on the tipping page', 'टिप वाले पेज पर मेरी फ़ोटो दिखाएँ')} checked={a.showPhoto} onChange={(showPhoto) => void act(() => sendTo('PUT', `${root}/account`, { enabled: a.enabled, showPhoto }), w('Saved.', 'सेव हो गया।'))} />
        <Txt kind="muted">{w('FastQue takes no share of your tips. Your salon cannot take or redirect them. You may owe tax on tips; please keep your statements.', 'FastQue आपकी टिप में से कुछ नहीं लेता। आपका सैलून इसे ले या कहीं और भेज नहीं सकता। टिप पर टैक्स लग सकता है; अपने स्टेटमेंट सँभालकर रखें।')}</Txt>
      </Box>
      {own?.awaitingStaffConfirmation && (
        <Box>
          <Txt kind="strong">{w('Your salon entered these details for you', 'आपके सैलून ने ये जानकारी आपके लिए भरी है')}</Txt>
          <Destination d={own} />
          <Txt kind="muted">{w('Accept only if this is your own UPI account. Nothing is used until you accept and FastQue has checked it.', 'तभी स्वीकार करें जब यह आपका अपना UPI खाता हो। आपके स्वीकार करने और FastQue की जाँच से पहले इसका इस्तेमाल नहीं होगा।')}</Txt>
          <Row>
            <Btn kind="primary" label={w('Yes, this is mine', 'हाँ, यह मेरा है')} disabled={busy} onPress={() => void act(() => sendTo('POST', `${root}/account/destinations/${own.id}/confirm`, { accept: true }))} />
            <Btn kind="danger" label={w('No, refuse', 'नहीं, मना करें')} disabled={busy} onPress={() => void act(() => sendTo('POST', `${root}/account/destinations/${own.id}/confirm`, { accept: false }))} />
          </Row>
        </Box>
      )}
      <Box>
        <Txt kind="strong">{w('Where your tips go', 'आपकी टिप कहाँ जाती है')}</Txt>
        {a.active ? <Destination d={a.active} /> : <Txt kind="muted">{w('No verified account yet', 'अभी कोई जाँचा हुआ खाता नहीं')}</Txt>}
        {own && !own.awaitingStaffConfirmation && <Destination d={own} />}
        {a.active && !qr && <Btn label={w('Show my personal UPI QR', 'मेरा निजी UPI QR दिखाएँ')} disabled={busy} onPress={() => void act(async () => setQr(await apiFetch(`${root}/account/qr`)))} />}
        {qr && (
          <>
            <QrMatrixView value={qr.upiUri} label={w('My UPI QR', 'मेरा UPI QR')} size={220} />
            <Txt kind="muted">{w('Payments to this QR go straight to your UPI. FastQue cannot see or check them, so they are not in your totals.', 'इस QR पर किया पेमेंट सीधे आपके UPI में जाता है। FastQue इसे देख या जाँच नहीं सकता, इसलिए यह आपके जोड़ में नहीं आता।')}</Txt>
            <Btn label={w('Save or share', 'सेव करें या भेजें')} onPress={() => void act(() => shareQrPicture(qr.upiUri, 'my-tip-qr'))} />
          </>
        )}
      </Box>
      <Box>
        <Txt kind="strong">{a.active ? w('Change my UPI account', 'मेरा UPI खाता बदलें') : w('Add my UPI account', 'मेरा UPI खाता जोड़ें')}</Txt>
        <Btn label={w('Read from a picture of my UPI QR', 'मेरे UPI QR की फ़ोटो से पढ़ें')} disabled={busy} onPress={() => void readQr()} />
        <Input label={w('Name on the account', 'खाते पर लिखा नाम')} value={form.holderName} onChange={(holderName) => setForm({ ...form, holderName })} max={80} />
        <Input label="UPI ID" value={form.vpa} onChange={(vpa) => setForm({ ...form, vpa })} keyboard="email-address" placeholder="name@bank" max={100} hint={w('Never share your UPI PIN or an OTP. FastQue never asks for them.', 'अपना UPI PIN या OTP किसी को न दें। FastQue ये कभी नहीं माँगता।')} />
        <Check label={w('This is my own account. FastQue may keep and check these details to send me tips.', 'यह मेरा अपना खाता है। मुझे टिप भेजने के लिए FastQue यह जानकारी रख और जाँच सकता है।')} checked={agree} onChange={setAgree} />
        <Btn kind="primary" label={w('Send for checking', 'जाँच के लिए भेजें')} disabled={busy || !agree || !form.holderName.trim() || !form.vpa.trim()} onPress={() => void act(() => sendTo('POST', `${root}/account/destinations`, { holderName: form.holderName.trim(), vpa: form.vpa.trim() }), w('Sent to FastQue for checking.', 'जाँच के लिए FastQue को भेज दिया।')).then((ok) => { if (ok) { setForm({ holderName: '', vpa: '' }); setAgree(false); } })} />
      </Box>
    </>
  );
}

function Cash({ root }: { root: string }) {
  const { w, hi } = useTipWords();
  const { data, error, busy, note, act } = useTipLoad<TipCashDto[]>(`${root}/cash`);
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(istToday());
  const [text, setText] = useState('');
  const paise = rupeesToPaise(amount);
  return (
    <>
      <Box>
        <Txt kind="muted">{w('Your own notes about cash tips. FastQue does not check them and they are never added to your digital tips.', 'नकद टिप के आपके अपने नोट। FastQue इनकी जाँच नहीं करता और ये डिजिटल टिप में कभी नहीं जुड़ते।')}</Txt>
        <Input label={w('Amount (₹)', 'रकम (₹)')} value={amount} onChange={setAmount} keyboard="decimal-pad" max={9} />
        <DateField label={w('Day', 'दिन')} value={day} onChange={setDay} max={istToday()} />
        <Input label={w('Note (optional)', 'नोट (ज़रूरी नहीं)')} value={text} onChange={setText} max={200} />
        <Btn kind="primary" label={w('Add note', 'नोट जोड़ें')} disabled={busy || !paise || paise < 100} onPress={() => void act(() => sendTo('POST', `${root}/cash`, { amountPaise: paise, receivedOn: day, ...(text.trim() ? { note: text.trim() } : {}) }), w('Noted.', 'लिख लिया।')).then((ok) => { if (ok) { setAmount(''); setText(''); } })} />
      </Box>
      {note && <Note {...note} />}
      {error && <Note tone="bad" text={error} />}
      {!data && !error && <Loading />}
      {data?.map((c) => <Box key={c.id}><Split><Txt kind="strong">{formatTip(c.amountPaise)}</Txt><Btn label={w('Remove', 'हटाएँ')} disabled={busy} onPress={() => void act(() => sendTo('DELETE', `${root}/cash/${c.id}`))} /></Split><Txt kind="muted">{`${dayText(c.receivedOn, hi)}${c.note ? ` · ${c.note}` : ''}`}</Txt></Box>)}
    </>
  );
}
