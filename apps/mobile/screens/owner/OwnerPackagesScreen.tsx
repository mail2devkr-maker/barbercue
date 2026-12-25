import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import {
  DASHBOARD_PATHS, PACKAGE_CARD_PATH, PACKAGE_MAX_SERVICES, PACKAGE_MAX_TIMES, PACKAGE_PAYMENT_METHODS, PACKAGE_VALID_MONTHS,
  formatMoney as money, packageFullPrice, packageWhatsAppText, readsHindi,
  type OwnerPackagesDto, type PackagePaymentMethod, type SalonServiceDto, type ShopPackageDto, type SoldPackageDto, type SoldPackagesPageDto, type SoldPackageState,
} from '@barbercue/shared';
import { base, Box, Btn, Chip, dayText, Expand, Input, isoToIst, Loading, Note, NoteHost, PageSheet, Row, Select, Split, TopNote, Txt } from '../../components/owner/kit';
import { ActionPill, EmptyState, Screen } from '../../components/ui';
import { apiFetch, ApiError } from '../../lib/api';
import { hiText } from '../../lib/hi-text';
import { newIdempotencyKey } from '../../lib/idempotency';
import { useLanguage } from '../../lib/language-context';
import { useSalon } from '../../lib/salon-context';
import { whatsappLink } from '../../lib/whatsapp';

const SITE = process.env.EXPO_PUBLIC_WEB_ORIGIN ?? 'https://fastque.com';
type Words = (english: string, hindi: string) => string;
function useWords(): { w: Words; hi: boolean } {
  const hi = readsHindi(useLanguage().language);
  return { hi, w: (english, hindi) => (hi ? hiText(hindi) : english) };
}
const send = <T,>(path: string, method: string, body?: unknown) => apiFetch<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const reasonOf = (w: Words, e: unknown) => (e instanceof ApiError ? e.message : w('That did not work. Please try again.', 'यह नहीं हो सका। कृपया फिर कोशिश करें।'));
const stateName = (w: Words, s: SoldPackageState) => ({
  ACTIVE: w('Active', 'चालू'), USED_UP: w('All used', 'सब इस्तेमाल हो गया'), EXPIRED: w('Expired', 'समय पूरा हो गया'), LEFT: w('Closed early', 'पहले बंद हुआ'),
}[s]);
const formatMoney = (amount: number, currency: string) => money(amount, currency, currency === 'INR' ? 'IN' : null);
const number = (text: string) => Number(text.replace(/,/g, '').trim() || NaN);

/** The website's "Packages" page in the app: same records and the same rules, all checked by the server. */
export default function OwnerPackagesScreen() {
  const { selectedSalonId } = useSalon();
  const { w } = useWords();
  return selectedSalonId ? <Packages key={selectedSalonId} salonId={selectedSalonId} /> : <Screen edges={['bottom']} contentStyle={base.page}><EmptyState title={w('Select a shop', 'दुकान चुनें')} /></Screen>;
}

function Packages({ salonId }: { salonId: string }) {
  const { w, hi } = useWords();
  const root = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}`;
  const packagesPath = `${root}/${DASHBOARD_PATHS.packages}`;
  const soldPath = `${root}/${DASHBOARD_PATHS.soldPackages}`;
  const [data, setData] = useState<OwnerPackagesDto | null>(null);
  const [services, setServices] = useState<SalonServiceDto[]>([]);
  const [sold, setSold] = useState<SoldPackagesPageDto | null>(null);
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [creating, setCreating] = useState(false);
  const [selling, setSelling] = useState<ShopPackageDto | null>(null);
  const [note, setNote] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);

  const fail = useCallback((e: unknown) => setNote({ text: reasonOf(w, e), tone: 'bad' }), [hi]); // eslint-disable-line react-hooks/exhaustive-deps -- w follows hi
  const loadPackages = useCallback(() => apiFetch<OwnerPackagesDto>(packagesPath).then(setData), [packagesPath]);
  const loadSold = useCallback((search: string, offset = 0) => apiFetch<SoldPackagesPageDto>(`${soldPath}?offset=${offset}${search ? `&q=${encodeURIComponent(search)}` : ''}`)
    .then((page) => setSold((cur) => (offset && cur ? { ...page, items: [...cur.items, ...page.items] } : page))), [soldPath]);
  const load = useCallback(() => Promise.all([
    loadPackages(), loadSold(asked),
    apiFetch<SalonServiceDto[]>(`${root}/${DASHBOARD_PATHS.services}`).then((list) => setServices(list.filter((s) => s.isActive))),
  ]).then(() => undefined, fail), [root, asked, loadPackages, loadSold, fail]);
  useEffect(() => { void load(); }, [load]);

  const setActive = (p: ShopPackageDto) => send(`${packagesPath}/${p.id}`, 'PATCH', { active: !p.active }).then(loadPackages).catch(fail);

  return (
    <NoteHost>
    <Screen scroll edges={['bottom']} contentStyle={base.page} refreshing={false} onRefresh={() => void load()}>
      <View style={base.gap}>
        <Box>
          <Txt kind="muted">{w('Sell several visits for one price. The customer pays you at the shop and uses the services one by one.', 'कई विज़िट एक ही कीमत में बेचें। ग्राहक दुकान पर पैसे देता है और एक-एक करके सर्विस लेता है।')}</Txt>
          <Txt kind="muted">{`• ${w(`Each package is valid for ${PACKAGE_VALID_MONTHS} months from the day you sell it.`, `हर पैकेज बेचने के दिन से ${PACKAGE_VALID_MONTHS} महीने तक चलता है।`)}`}</Txt>
          <Txt kind="muted">{`• ${w('If the customer leaves early, you pay back what was paid minus the used services at full price.', 'ग्राहक बीच में छोड़े, तो ली हुई सर्विस की पूरी कीमत काटकर बाकी पैसे आप लौटाते हैं।')}`}</Txt>
          <Txt kind="muted">{`• ${w('The money goes straight to you. FastQue does not collect it.', 'पैसे सीधे आपको मिलते हैं। FastQue पैसे नहीं लेता।')}`}</Txt>
        </Box>
        <TopNote text={note?.text} tone={note?.tone} />
        {!data && !note && <Loading />}
        {data && (
          <>
            <Txt kind="h2">{w('Packages you sell', 'आपके पैकेज')}</Txt>
            {data.packages.length === 0 && <Txt kind="muted">{w('You have no packages yet. Example: 5 haircuts for the price of 4.', 'अभी कोई पैकेज नहीं है। जैसे: 4 हेयरकट की कीमत में 5 हेयरकट।')}</Txt>}
            {data.packages.map((p) => (
              <Box key={p.id}>
                <Txt kind="strong">{p.name}</Txt>
                <Txt>{p.fullPrice > p.price ? w(`${formatMoney(p.price, data.currency)} instead of ${formatMoney(p.fullPrice, data.currency)}`, `${formatMoney(p.price, data.currency)}, अलग-अलग लेने पर ${formatMoney(p.fullPrice, data.currency)}`) : formatMoney(p.price, data.currency)}</Txt>
                {p.items.map((i) => <Txt key={i.serviceId} kind="muted">{`${i.times} × ${i.name}`}</Txt>)}
                {!p.active && <Txt kind="muted">{w('Not on sale. Packages already sold stay valid.', 'अभी बिक्री बंद है। बिके हुए पैकेज चलते रहेंगे।')}</Txt>}
                <Row>
                  {p.active && <Btn kind="primary" label={w('Sell', 'बेचें')} a11y={w(`Sell ${p.name}`, `${p.name} बेचें`)} onPress={() => { setNote(null); setSelling(p); }} />}
                  <Btn label={p.active ? w('Stop selling', 'बिक्री बंद करें') : w('Sell again', 'फिर से बेचें')} onPress={() => void setActive(p)} />
                </Row>
              </Box>
            ))}
            {services.length ? <Btn kind="primary" label={w('Make a package', 'पैकेज बनाएँ')} onPress={() => { setNote(null); setCreating(true); }} />
              : <Txt kind="muted">{w('Add your services first. Then you can make a package.', 'पहले अपनी सर्विस जोड़ें, फिर पैकेज बना सकेंगे।')}</Txt>}

            <Txt kind="h2">{w('Sold packages', 'बिके हुए पैकेज')}</Txt>
            <Input label={w('Customer name or phone number', 'ग्राहक का नाम या फ़ोन नंबर')} value={q} onChange={setQ} max={60} />
            <Btn label={w('Search', 'खोजें')} onPress={() => { setAsked(q.trim()); if (q.trim() === asked) void loadSold(asked).catch(fail); }} />
            {sold?.items.length === 0 && <Txt kind="muted">{asked ? w('No sold package found.', 'ऐसा कोई पैकेज नहीं मिला।') : w('You have not sold a package yet.', 'अभी कोई पैकेज नहीं बिका है।')}</Txt>}
            {sold?.items.map((s) => <Sold key={s.id} sold={s} path={`${soldPath}/${s.id}`} onChange={(next) => { setNote(null); setSold((cur) => cur && { ...cur, items: cur.items.map((x) => (x.id === next.id ? next : x)) }); }} />)}
            {sold?.nextOffset != null && <Btn label={w('Show more', 'और दिखाएँ')} onPress={() => void loadSold(asked, sold.nextOffset ?? 0).catch(fail)} />}
          </>
        )}
      </View>
      {data && (
        <PageSheet visible={creating} title={w('Make a package', 'पैकेज बनाएँ')} onClose={() => setCreating(false)}>
          <Create path={packagesPath} services={services} currency={data.currency} onDone={() => { setCreating(false); setNote({ text: w('Package created. Customers can see it on your shop page.', 'पैकेज बन गया। ग्राहक इसे आपकी दुकान के पेज पर देख सकते हैं।'), tone: 'good' }); void loadPackages().catch(fail); }} />
        </PageSheet>
      )}
      {data && (
        <PageSheet visible={!!selling} title={selling?.name ?? ''} onClose={() => setSelling(null)}>
          {selling && (
            <Sell path={soldPath} offer={selling} currency={data.currency} onDone={(s) => {
              setSelling(null); setQ(''); setAsked('');
              const until = dayText(isoToIst(s.expiresAt), hi);
              setNote({ text: w(`Package sold. It is valid until ${until}.`, `पैकेज बिक गया। यह ${until} तक चलेगा।`), tone: 'good' });
              void loadSold('').catch(fail);
            }} />
          )}
        </PageSheet>
      )}
    </Screen>
    </NoteHost>
  );
}

function Create({ path, services, currency, onDone }: { path: string; services: SalonServiceDto[]; currency: string; onDone: () => void }) {
  const { w } = useWords();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [rows, setRows] = useState([{ serviceId: '', times: '5' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = rows.map((r) => ({ serviceId: r.serviceId, times: number(r.times) }));
  const chosen = items.every((i) => i.serviceId && Number.isInteger(i.times) && i.times >= 1 && i.times <= PACKAGE_MAX_TIMES);
  const full = chosen ? packageFullPrice(items.map((i) => ({ times: i.times, fullPrice: services.find((s) => s.id === i.serviceId)?.price ?? 0 }))) : null;
  const amount = number(price);
  const change = (at: number, patch: Partial<(typeof rows)[number]>) => setRows((cur) => cur.map((r, n) => (n === at ? { ...r, ...patch } : r)));
  const save = async () => {
    if (full !== null && amount > full) { setError(w('The package costs more than the same services one by one. Lower the price.', 'पैकेज की कीमत अलग-अलग सर्विस से ज़्यादा है। कीमत कम करें।')); return; }
    setBusy(true); setError(null);
    try { await send(path, 'POST', { name: name.trim(), price: amount, items }); onDone(); } catch (e) { setError(reasonOf(w, e)); setBusy(false); }
  };
  return (
    <View style={base.gap}>
      <Input label={w('Package name', 'पैकेज का नाम')} value={name} onChange={setName} max={80} />
      {rows.map((r, n) => (
        <Box key={n}>
          <Select
            label={w('Service', 'सर्विस')} value={r.serviceId} placeholder={w('Choose a service', 'सर्विस चुनें')} onChange={(serviceId) => change(n, { serviceId })}
            options={services.filter((s) => s.id === r.serviceId || !rows.some((x) => x.serviceId === s.id)).map((s) => ({ id: s.id, label: `${s.name} (${formatMoney(s.price ?? 0, currency)})` }))}
          />
          <Input label={w('Times', 'कितनी बार')} value={r.times} onChange={(times) => change(n, { times })} keyboard="number-pad" max={2} />
          {rows.length > 1 && <Btn label={w('Remove', 'हटाएँ')} onPress={() => setRows((cur) => cur.filter((_, x) => x !== n))} />}
        </Box>
      ))}
      {rows.length < Math.min(PACKAGE_MAX_SERVICES, services.length) && <Btn label={w('Add another service', 'एक और सर्विस जोड़ें')} onPress={() => setRows((cur) => [...cur, { serviceId: '', times: '1' }])} />}
      {full !== null && <Txt kind="muted">{w(`Price one by one: ${formatMoney(full, currency)}`, `अलग-अलग लेने पर कीमत: ${formatMoney(full, currency)}`)}</Txt>}
      <Input label={w('Package price', 'पैकेज की कीमत')} value={price} onChange={setPrice} keyboard="decimal-pad" max={9} />
      {!!error && <Note text={error} tone="bad" />}
      <Btn kind="primary" disabled={busy || !chosen || name.trim().length < 2 || !(amount > 0)} label={busy ? w('Saving…', 'सेव हो रहा है…') : w('Save package', 'पैकेज सेव करें')} onPress={() => void save()} />
    </View>
  );
}

function Sell({ path, offer, currency, onDone }: { path: string; offer: ShopPackageDto; currency: string; onDone: (sold: SoldPackageDto) => void }) {
  const { w } = useWords();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [paidBy, setPaidBy] = useState<PackagePaymentMethod>('CASH');
  const [requestKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label: Record<PackagePaymentMethod, string> = { CASH: w('Cash', 'नकद'), UPI: 'UPI', CARD: w('Card', 'कार्ड'), OTHER: w('Other', 'अन्य') };
  const save = async () => {
    setBusy(true); setError(null);
    try { onDone(await send<SoldPackageDto>(path, 'POST', { packageId: offer.id, price: offer.price, phone, paidBy, requestKey, ...(name.trim() ? { name: name.trim() } : {}) })); } catch (e) { setError(reasonOf(w, e)); setBusy(false); }
  };
  return (
    <View style={base.gap}>
      {offer.items.map((i) => <Txt key={i.serviceId} kind="muted">{`${i.times} × ${i.name}`}</Txt>)}
      <Input label={w('Customer phone number', 'ग्राहक का फ़ोन नंबर')} value={phone} onChange={setPhone} keyboard="phone-pad" max={32} />
      <Input label={w('Customer name', 'ग्राहक का नाम')} value={name} onChange={setName} max={60} />
      <Select label={w('Paid by', 'भुगतान कैसे हुआ')} value={paidBy} options={PACKAGE_PAYMENT_METHODS.map((id) => ({ id, label: label[id] }))} onChange={(id) => setPaidBy(id as PackagePaymentMethod)} />
      <Txt kind="muted">{w('Take the money first. The customer sees the package in FastQue when signed in with this phone number.', 'पहले पैसे लें। ग्राहक इसी फ़ोन नंबर से लॉगिन करे, तो उसे FastQue में पैकेज दिखेगा।')}</Txt>
      {!!error && <Note text={error} tone="bad" />}
      <Btn kind="primary" disabled={busy || !phone.trim()} label={busy ? w('Saving…', 'सेव हो रहा है…') : w(`I received ${formatMoney(offer.price, currency)}`, `मुझे ${formatMoney(offer.price, currency)} मिल गए`)} onPress={() => void save()} />
    </View>
  );
}

function Sold({ sold, path, onChange }: { sold: SoldPackageDto; path: string; onChange: (next: SoldPackageDto) => void }) {
  const { w, hi } = useWords();
  const { language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (n: number) => formatMoney(n, sold.currency);
  const day = (iso: string) => dayText(isoToIst(iso), hi);
  const run = async (work: () => Promise<SoldPackageDto>) => {
    setBusy(true); setError(null);
    try { onChange(await work()); setLeaving(false); } catch (e) { setError(reasonOf(w, e)); } finally { setBusy(false); }
  };
  const whatsapp = () => void Linking.openURL(whatsappLink(packageWhatsAppText(language, {
    customerName: sold.customerName, shopName: sold.shopName, packageName: sold.packageName, url: `${SITE}${PACKAGE_CARD_PATH}/${sold.id}`,
  }), sold.customerPhone)).catch(() => undefined);
  return (
    <Box>
      <Split>
        <View style={base.grow}><Txt kind="strong">{sold.customerName ?? sold.customerPhone ?? w('Customer', 'ग्राहक')}</Txt></View>
        <Chip text={stateName(w, sold.state)} tone={sold.state === 'ACTIVE' ? 'ok' : 'plain'} />
      </Split>
      {!!sold.customerName && !!sold.customerPhone && <Txt kind="muted">{sold.customerPhone}</Txt>}
      <Txt kind="muted">{`${sold.packageName} · ${money(sold.paid)}`}</Txt>
      <Txt kind="muted">{w(`Valid until ${day(sold.expiresAt)}`, `${day(sold.expiresAt)} तक चलेगा`)}</Txt>
      {sold.items.map((i) => (
        <Split key={i.serviceId}>
          <View style={base.grow}><Txt>{i.name}</Txt><Txt kind="muted">{w(`${i.left} of ${i.times} left`, `${i.times} में से ${i.left} बाकी`)}</Txt></View>
          {sold.state === 'ACTIVE' && i.left > 0 && (
            <Btn kind="primary" disabled={busy || leaving} label={w('Use 1', '1 इस्तेमाल करें')} a11y={w(`Use 1 ${i.name}`, `1 ${i.name} इस्तेमाल करें`)} onPress={() => void run(() => send(`${path}/uses`, 'POST', { serviceId: i.serviceId, requestKey: newIdempotencyKey() }))} />
          )}
        </Split>
      ))}
      {sold.uses.length > 0 && (
        <Expand label={w('Used services', 'ली हुई सर्विस')}>
          {sold.uses.map((u) => (
            <Split key={u.id}>
              <View style={base.grow}><Txt>{u.name}</Txt><Txt kind="muted">{day(u.usedAt)}</Txt></View>
              {u.canUndo && <Btn disabled={busy || leaving} label={w('Take back', 'वापस लें')} onPress={() => void run(() => send(`${path}/uses/${u.id}`, 'DELETE'))} />}
            </Split>
          ))}
        </Expand>
      )}
      {sold.refunded !== null && <Txt kind="muted">{w(`You paid back ${money(sold.refunded)}`, `आपने ${money(sold.refunded)} लौटाए`)}</Txt>}
      {sold.state === 'ACTIVE' && !leaving && (
        <Row>
          {!!sold.customerPhone && <ActionPill kind="whatsapp" title={w('Send on WhatsApp', 'WhatsApp पर भेजें')} onPress={whatsapp} />}
          <Btn disabled={busy} label={w('Customer wants to leave', 'ग्राहक छोड़ना चाहता है')} onPress={() => setLeaving(true)} />
        </Row>
      )}
      {sold.refundNow !== null && leaving && (
        <Box>
          <Txt>{w(`Paid: ${money(sold.paid)}`, `दिए थे: ${money(sold.paid)}`)}</Txt>
          <Txt>{w(`Used services at full price: ${money(packageFullPrice(sold.items.map((i) => ({ times: i.used, fullPrice: i.fullPrice }))))}`, `ली हुई सर्विस की पूरी कीमत: ${money(packageFullPrice(sold.items.map((i) => ({ times: i.used, fullPrice: i.fullPrice }))))}`)}</Txt>
          <Txt kind="strong">{w(`Pay back to the customer: ${money(sold.refundNow)}`, `ग्राहक को लौटाने हैं: ${money(sold.refundNow)}`)}</Txt>
          <Txt kind="muted">{w('Pay this amount yourself. The package then closes and cannot be opened again.', 'यह रकम आप खुद लौटाएँ। इसके बाद पैकेज बंद हो जाएगा और दोबारा नहीं खुलेगा।')}</Txt>
          <Row>
            <Btn kind="danger" disabled={busy} label={sold.refundNow > 0 ? w('I paid it back, close', 'मैंने लौटा दिए, बंद करें') : w('Close the package', 'पैकेज बंद करें')} onPress={() => void run(() => send(`${path}/leave`, 'POST', { refund: sold.refundNow }))} />
            <Btn disabled={busy} label={w('Keep the package', 'पैकेज रहने दें')} onPress={() => setLeaving(false)} />
          </Row>
        </Box>
      )}
      {!!error && <Note text={error} tone="bad" />}
    </Box>
  );
}
