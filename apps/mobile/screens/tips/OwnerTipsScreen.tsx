import { useState } from 'react';
import { TIP_CHANNEL_LABEL, formatTip, type TipDestinationInput, type TipOwnerDashboardDto } from '@barbercue/shared';
import { Box, Btn, Check, Chip, DateField, Facts, Input, Loading, Note, PageSheet, Split, Tiles, Txt, base, istToday } from '../../components/owner/kit';
import { EmptyState, Screen } from '../../components/ui';
import { useSalon } from '../../lib/salon-context';
import { sendTo, shareTipFile, useTipWords } from '../../lib/tips';
import { useTipLoad } from './StaffTipsScreen';

/** Digital Tips for the salon: sums, switches and who is ready. Never who earned how much. */
export default function OwnerTipsScreen() {
  const { w } = useTipWords();
  const { selectedSalonId } = useSalon();
  return <Screen contentStyle={base.page} edges={['bottom']}>{selectedSalonId ? <OwnerTips key={selectedSalonId} root={`tips/salons/${selectedSalonId}`} /> : <EmptyState title={w('Select a shop', 'दुकान चुनें')} />}</Screen>;
}

function OwnerTips({ root }: { root: string }) {
  const { w } = useTipWords();
  const [range, setRange] = useState({ from: '', to: '' });
  const q = new URLSearchParams(Object.entries(range).filter(([, v]) => v)).toString();
  const { data: d, error, note, busy, act } = useTipLoad<TipOwnerDashboardDto>(`${root}/dashboard?${q}`);
  const [adding, setAdding] = useState<{ staffId: string; name: string } | null>(null);
  const [form, setForm] = useState<TipDestinationInput>({ holderName: '', vpa: '' });
  if (error) return <Note tone="bad" text={error} />;
  if (!d) return <Loading />;
  const c = d.settings;
  const set = (patch: object) => void act(() => sendTo('PATCH', `${root}/settings`, patch), w('Saved.', 'सेव हो गया।'));
  const state = (st: TipOwnerDashboardDto['staff'][number]['destinationStatus']) => ({ NONE: w('No account yet', 'अभी कोई खाता नहीं'), PENDING: w('FastQue is checking', 'FastQue जाँच रहा है'), VERIFIED: w('Verified', 'जाँचा हुआ'), REJECTED: w('Not accepted', 'स्वीकार नहीं हुआ'), DISABLED: w('Switched off', 'बंद किया गया'), VERIFICATION_REQUIRED: w('Needs a new check', 'फिर से जाँच चाहिए') })[st];
  return (
    <>
      <Txt kind="muted">{w('Tips belong to your staff. They are not salon sales, and FastQue takes no share of them.', 'टिप आपके स्टाफ़ की है। यह सैलून की बिक्री नहीं है और FastQue इसमें से कुछ नहीं लेता।')}</Txt>
      {note && <Note {...note} />}
      <Box>
        {!c.allowed && <Note text={w('FastQue has not opened digital tips for your salon yet. Please ask FastQue support.', 'FastQue ने आपके सैलून के लिए डिजिटल टिप अभी शुरू नहीं की है। FastQue सपोर्ट से पूछें।')} />}
        {(c.allowed || c.enabled) && <Check label={w('Customers can tip my staff', 'ग्राहक मेरे स्टाफ़ को टिप दे सकते हैं')} checked={c.enabled} onChange={(enabled) => set({ enabled })} />}
        <Check label={w('Print the tipping QR on invoices and receipts', 'इनवॉइस और रसीद पर टिप का QR छापें')} checked={c.invoiceQrEnabled} onChange={(invoiceQrEnabled) => set({ invoiceQrEnabled })} />
        <Check label={w('Send one friendly notice after a visit (at most one in two weeks per customer)', 'विज़िट के बाद एक छोटी सूचना भेजें (हर ग्राहक को दो हफ़्ते में ज़्यादा से ज़्यादा एक)')} checked={c.remindersEnabled} onChange={(remindersEnabled) => set({ remindersEnabled })} />
      </Box>
      <Box>
        <DateField label={w('From', 'से')} value={range.from} onChange={(from) => setRange({ ...range, from })} max={istToday()} optional />
        <DateField label={w('To', 'तक')} value={range.to} onChange={(to) => setRange({ ...range, to })} max={istToday()} optional />
        <Btn label={w('Report (CSV)', 'रिपोर्ट (CSV)')} disabled={busy} onPress={() => void act(() => shareTipFile(`${root}/report.csv?${q}`, 'salon-tips.csv', 'text/csv'))} />
      </Box>
      <Tiles items={[[w('Confirmed tips', 'पक्की टिप'), formatTip(d.confirmed.paise)], [w('Average tip', 'औसत टिप'), formatTip(d.averagePaise)], [w('Customers who tipped', 'टिप देने वाले ग्राहक'), d.customers], [w('Visits with a tip', 'टिप वाली विज़िट'), d.adoptionPercent === null ? '—' : `${d.adoptionPercent}%`], [w('Reached staff accounts', 'स्टाफ़ के खाते में पहुँची'), formatTip(d.settledPaise)], [w('On the way to staff', 'स्टाफ़ के पास जा रही है'), formatTip(d.pendingSettlementPaise)]]} />
      {d.byService.length > 0 && <Box><Txt kind="strong">{w('By service', 'सर्विस के हिसाब से')}</Txt><Facts rows={d.byService.map((r) => [r.service, `${formatTip(r.paise)} · ${r.count}`])} /></Box>}
      {d.byChannel.length > 0 && <Box><Txt kind="strong">{w('How customers tipped', 'ग्राहकों ने टिप कैसे दी')}</Txt><Facts rows={d.byChannel.map((r) => [TIP_CHANNEL_LABEL[r.channel], `${formatTip(r.paise)} · ${r.count}`])} /></Box>}
      <Box>
        <Txt kind="strong">{w('Staff', 'स्टाफ़')}</Txt>
        <Txt kind="muted">{w('Each person switches tips on and enters their own account. You can type the details for someone; they must confirm them.', 'हर व्यक्ति ख़ुद टिप चालू करता है और अपना खाता भरता है। आप किसी के लिए जानकारी भर सकते हैं; उन्हें इसकी पुष्टि करनी होगी।')}</Txt>
        {d.staff.map((p) => (
          <Box key={p.staffId}>
            <Split><Txt kind="strong">{p.name}</Txt><Chip text={state(p.destinationStatus)} tone={p.destinationStatus === 'VERIFIED' ? 'ok' : 'plain'} /></Split>
            <Txt kind="muted">{p.enabled ? w('Tips on', 'टिप चालू') : w('Tips off', 'टिप बंद')}</Txt>
            {(p.destinationStatus === 'NONE' || p.destinationStatus === 'REJECTED') && <Btn label={w('Enter details', 'जानकारी भरें')} onPress={() => { setForm({ holderName: '', vpa: '' }); setAdding(p); }} />}
          </Box>
        ))}
      </Box>
      <PageSheet visible={!!adding} title={adding?.name ?? ''} onClose={() => setAdding(null)}>
        <Input label={w('Name on the account', 'खाते पर लिखा नाम')} value={form.holderName} onChange={(holderName) => setForm({ ...form, holderName })} max={80} />
        <Input label="UPI ID" value={form.vpa} onChange={(vpa) => setForm({ ...form, vpa })} keyboard="email-address" max={100} />
        <Btn kind="primary" label={w('Send', 'भेजें')} disabled={busy || !form.holderName.trim() || !form.vpa.trim()} onPress={() => void act(() => sendTo('POST', `${root}/staff/${adding!.staffId}/destination`, { holderName: form.holderName.trim(), vpa: form.vpa.trim() }), w('Sent. This person must confirm the details in My Tips.', 'भेज दिया। इन्हें “मेरी टिप” में इसकी पुष्टि करनी होगी।')).then(() => setAdding(null))} />
      </PageSheet>
    </>
  );
}
