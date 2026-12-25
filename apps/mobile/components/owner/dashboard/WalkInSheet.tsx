import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, StaffMemberStatus, createQueueCustomerSchema, formatMoney, searchSalonServices, type DashboardQueueDto, type QueueEntryDetailDto, type SalonServiceDto, type ServiceOptionDto, type StaffOptionDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../../lib/api';
import { newIdempotencyKey } from '../../../lib/idempotency';
import { font, fontSize, lineHeightFor, radius, space } from '../../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { InlineError, PremiumButton, PremiumTextField } from '../../ui';
import { salonPath } from './data';
import { DetailSheet, TextLink, useSay } from './parts';

/**
 * "Add walk-in": the website's "New Live Queue customer" form (NewQueueCustomerDialog.tsx) over the same
 * endpoint. The phone number and email are only sent when the customer agreed to be contacted.
 */
export function WalkInSheet({ salonId, onClose, onAdded, onOpenQueue, onNewBooking }: {
  salonId: string;
  onClose: () => void;
  onAdded: () => void;
  onOpenQueue: () => void;
  onNewBooking: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { say } = useSay();
  const [snapshot, setSnapshot] = useState<DashboardQueueDto | null>(null);
  // The Shop page's own service list. The queue's shorter copy is only used when this one does not load.
  const [catalog, setCatalog] = useState<SalonServiceDto[] | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [pickersFailed, setPickersFailed] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [serviceId, setServiceId] = useState('');
  const [staffId, setStaffId] = useState('');
  // Who does the chosen service; null = no service chosen, or the list did not load (then everyone is offered and the server checks).
  const [qualified, setQualified] = useState<string[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  // The same details sent again (after a lost reply) carry the same key, so nobody is added twice.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPickersFailed(false);
    setCatalogFailed(false);
    apiFetch<SalonServiceDto[]>(salonPath(salonId, DASHBOARD_PATHS.services))
      .then((next) => { if (!cancelled) setCatalog(next); })
      .catch(() => { if (!cancelled) setCatalogFailed(true); });
    apiFetch<DashboardQueueDto>(salonPath(salonId, DASHBOARD_PATHS.queue))
      .then((next) => { if (!cancelled) setSnapshot(next); })
      .catch(() => { if (!cancelled) setPickersFailed(true); });
    return () => { cancelled = true; };
  }, [salonId, reloads]);

  useEffect(() => {
    setQualified(null);
    if (!serviceId) return undefined;
    let cancelled = false;
    apiFetch<StaffOptionDto[]>(`salons/${salonId}/booking/staff?serviceIds=${serviceId}`)
      .then((list) => {
        if (cancelled) return;
        const ids = list.map((s) => s.id);
        setQualified(ids);
        setStaffId((current) => (ids.includes(current) ? current : ''));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [salonId, serviceId]);

  const hasContact = Boolean(phone.trim() || email.trim());

  async function submit() {
    setError(null);
    if (!name.trim()) { setError(say('Write the customer’s name.', 'ग्राहक का नाम लिखें।')); return; }
    if (hasContact && !consent) { setError(say('Tick the box if the customer agreed to be contacted, or remove the number and email.', 'ग्राहक ने संपर्क की सहमति दी हो तो बॉक्स चुनें, नहीं तो नंबर और ईमेल हटा दें।')); return; }
    const parsed = createQueueCustomerSchema.safeParse({
      name,
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
      contactConsent: hasContact ? consent : false,
      ...(serviceId ? { serviceId } : {}),
      ...(staffId ? { preferredStaffId: staffId } : {}),
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      setError(field === 'phone'
        ? say('Check the mobile number.', 'मोबाइल नंबर जाँचें।')
        : field === 'email' ? say('Check the email address.', 'ईमेल पता जाँचें।')
        : say('Check the customer’s name.', 'ग्राहक का नाम जाँचें।'));
      return;
    }
    const body = JSON.stringify(parsed.data);
    if (attempt.current?.body !== body) attempt.current = { body, key: newIdempotencyKey() };
    setBusy(true);
    try {
      await apiFetch<QueueEntryDetailDto>(salonPath(salonId, 'queue/customers'), { method: 'POST', headers: { 'Idempotency-Key': attempt.current.key }, body });
      setAdded(parsed.data.name);
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : say('Could not add this customer. Try again.', 'ग्राहक नहीं जुड़ सका। फिर कोशिश करें।'));
    } finally {
      setBusy(false);
    }
  }

  function another() {
    attempt.current = null;
    setAdded(null); setName(''); setPhone(''); setEmail(''); setConsent(false); setServiceId(''); setStaffId(''); setSearch('');
  }

  const barbers = (snapshot?.staffRoster ?? []).filter((s) => s.status === StaffMemberStatus.ACTIVE && (!qualified || qualified.includes(s.id)));
  const services: (ServiceOptionDto & Partial<SalonServiceDto>)[] = catalog?.filter((s) => s.isActive) ?? (catalogFailed ? snapshot?.services : null) ?? [];
  const switchedOff = catalog ? catalog.length - services.length : 0;
  const servicesFailed = catalogFailed && pickersFailed;
  const servicesLoaded = Boolean(catalog || (catalogFailed && snapshot));
  const found = searchSalonServices(services, search);
  const chosen = services.find((s) => s.id === serviceId);
  // Same wording as the Shop page: "₹200 · 30 min".
  const details = (s: (typeof services)[number]) => [
    s.price === undefined ? null : formatMoney(s.price, s.currency ?? null),
    s.durationMinutes ? `${s.durationMinutes} ${say('min', 'मिनट')}` : null,
  ].filter(Boolean).join(' · ');
  const option = (key: string, label: string, on: boolean, choose: () => void) => (
    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={choose} style={[styles.option, on && styles.optionOn]}>
      <Text style={[styles.optionText, on && styles.optionTextOn]}>{label}</Text>
    </Pressable>
  );

  return (
    <DetailSheet visible title={say('Add walk-in', 'वॉक-इन जोड़ें')} onClose={onClose}>
      {added ? (
        <>
          <Text style={styles.done}>{`✓  ${say(`${added} is in the Live Queue.`, `${added} लाइव कतार में हैं।`)}`}</Text>
          <PremiumButton title={say('Open Live Queue', 'लाइव कतार खोलें')} onPress={onOpenQueue} />
          <PremiumButton title={say('Add another walk-in', 'एक और वॉक-इन जोड़ें')} variant="secondary" onPress={another} />
        </>
      ) : (
        <>
          <Text style={styles.muted}>{say('For someone who is here now and wants the next free barber.', 'जो ग्राहक अभी दुकान पर है और अगला खाली बार्बर चाहता है, उसके लिए।')}</Text>
          {error ? <InlineError message={error} /> : null}
          <Text style={styles.label}>{say('Customer name', 'ग्राहक का नाम')}</Text>
          <PremiumTextField accessibilityLabel={say('Customer name', 'ग्राहक का नाम')} value={name} onChangeText={setName} maxLength={60} autoComplete="off" />
          <Text style={styles.label}>{say('Mobile number (optional)', 'मोबाइल नंबर (वैकल्पिक)')}</Text>
          <PremiumTextField accessibilityLabel={say('Mobile number (optional)', 'मोबाइल नंबर (वैकल्पिक)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} placeholder="98765 43210" autoComplete="off" />
          <Text style={styles.label}>{say('Email (optional)', 'ईमेल (वैकल्पिक)')}</Text>
          <PremiumTextField accessibilityLabel={say('Email (optional)', 'ईमेल (वैकल्पिक)')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={160} placeholder="name@example.com" autoComplete="off" />
          {hasContact ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent((v) => !v)} style={styles.check}>
              <View style={[styles.box, consent && styles.boxOn]}>{consent ? <Text style={styles.tick}>✓</Text> : null}</View>
              <Text style={styles.checkText}>{say('The customer agreed that the shop may save their number or email and contact them about this visit.', 'ग्राहक ने इस विज़िट के बारे में संपर्क के लिए नंबर या ईमेल सहेजने की सहमति दी है।')}</Text>
            </Pressable>
          ) : null}
          <Text style={styles.label}>{say('Service', 'सेवा')}</Text>
          {services.length > 0 ? (
            chosen ? (
              <View style={[styles.serviceRow, styles.serviceChosen]}>
                <View style={styles.serviceWords}>
                  <Text style={styles.serviceName}>{chosen.name}</Text>
                  <Text style={styles.servicePrice}>{details(chosen)}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={say('Change the service', 'सेवा बदलें')} hitSlop={10} onPress={() => setServiceId('')} style={styles.change}>
                  <Text style={styles.changeText}>{say('Change', 'बदलें')}</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <PremiumTextField accessibilityLabel={say('Search services', 'सेवा खोजें')} value={search} onChangeText={setSearch} placeholder={say(`Search ${services.length} services`, `${services.length} सेवाओं में खोजें`)} maxLength={60} autoCorrect={false} autoComplete="off" />
                <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.serviceList} accessibilityLabel={say('Service', 'सेवा')}>
                  {found.map((s, i) => (
                    <Pressable key={s.id} accessibilityRole="button" accessibilityLabel={`${s.name}, ${details(s)}`} onPress={() => setServiceId(s.id)} style={({ pressed }) => [styles.serviceRow, i > 0 && styles.serviceLine, pressed && styles.pressed]}>
                      <Text style={[styles.serviceName, styles.serviceWords]}>{s.name}</Text>
                      <Text style={styles.servicePrice}>{details(s)}</Text>
                    </Pressable>
                  ))}
                  {found.length === 0 ? <Text style={[styles.muted, styles.noMatch]}>{say(`No service matches “${search.trim()}”.`, `“${search.trim()}” से कोई सेवा नहीं मिली।`)}</Text> : null}
                </ScrollView>
                <Text style={styles.muted}>{say('You can also choose it later. A service is needed before a barber can be assigned automatically.', 'सेवा बाद में भी चुन सकते हैं। बार्बर अपने आप असाइन होने के लिए सेवा ज़रूरी है।')}</Text>
                {switchedOff > 0 ? <Text style={styles.muted}>{say(`${switchedOff} switched-off ${switchedOff === 1 ? 'service is' : 'services are'} not shown. Turn ${switchedOff === 1 ? 'it' : 'them'} on in the Shop page.`, `${switchedOff} बंद सेवाएँ नहीं दिखाई गईं। दुकान पेज पर चालू करें।`)}</Text> : null}
              </>
            )
          ) : <Text style={styles.muted}>{servicesFailed ? say('Could not load your services.', 'आपकी सेवाएँ लोड नहीं हुईं।') : servicesLoaded ? say('Your shop has no active service yet. Add one in the Shop page.', 'दुकान में अभी कोई चालू सेवा नहीं है। दुकान पेज पर जोड़ें।') : say('Loading services…', 'सेवाएँ लोड हो रही हैं…')}</Text>}
          <Text style={styles.label}>{say('Staff name (optional)', 'स्टाफ़ का नाम (वैकल्पिक)')}</Text>
          {barbers.length > 0 ? (
            <View accessibilityRole="radiogroup" accessibilityLabel={say('Staff name (optional)', 'स्टाफ़ का नाम (वैकल्पिक)')} style={styles.options}>
              {option('any', say('Any available barber', 'कोई भी उपलब्ध बार्बर'), staffId === '', () => setStaffId(''))}
              {barbers.map((s) => option(s.id, s.displayName, staffId === s.id, () => setStaffId(s.id)))}
            </View>
          ) : <Text style={styles.muted}>{pickersFailed ? say('Could not load your staff.', 'आपका स्टाफ़ लोड नहीं हुआ।') : !snapshot ? say('Loading staff…', 'स्टाफ़ लोड हो रहा है…') : qualified ? say('No active staff member does this service.', 'कोई चालू स्टाफ़ यह सेवा नहीं करता।') : say('Your shop has no active staff yet.', 'दुकान में अभी कोई चालू स्टाफ़ नहीं है।')}</Text>}
          {pickersFailed ? (
            <>
              <TextLink title={say('Load services and staff again', 'सेवाएँ और स्टाफ़ फिर से लोड करें')} onPress={() => setReloads((n) => n + 1)} />
              <Text style={styles.muted}>{say('You can still add the customer now and choose these in Live Queue.', 'ग्राहक को अभी जोड़ सकते हैं और ये लाइव कतार में चुन सकते हैं।')}</Text>
            </>
          ) : null}
          <PremiumButton title={say('Add to Live Queue', 'लाइव कतार में जोड़ें')} onPress={() => void submit()} loading={busy} style={styles.submit} />
          <TextLink title={say('Need a set time instead? New booking', 'तय समय चाहिए? नई बुकिंग')} onPress={onNewBooking} />
        </>
      )}
    </DetailSheet>
  );
}

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => StyleSheet.create({
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
  label: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text, marginBottom: -space[2] },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: fastQue.textMuted, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: fastQue.pink, backgroundColor: fastQue.pink },
  tick: { color: '#ffffff', fontFamily: font.bodyBold, fontSize: 14, lineHeight: 18 },
  checkText: { flex: 1, fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  serviceList: { maxHeight: 292, borderWidth: 1, borderColor: fastQue.border, borderRadius: radius.md },
  serviceRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2], paddingHorizontal: space[3] },
  serviceLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fastQue.border },
  serviceChosen: { borderWidth: 1, borderColor: fastQue.pink, borderRadius: radius.md, backgroundColor: resolved === 'light' ? 'rgba(209,8,111,0.08)' : 'rgba(242,10,131,0.16)' },
  serviceWords: { flex: 1, minWidth: 0 },
  serviceName: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  servicePrice: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary },
  change: { minHeight: 32, justifyContent: 'center' },
  changeText: { fontFamily: font.bodyBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.pink },
  noMatch: { padding: space[3] },
  pressed: { opacity: 0.7 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: fastQue.border },
  optionOn: { borderColor: fastQue.pink, backgroundColor: resolved === 'light' ? 'rgba(209,8,111,0.08)' : 'rgba(242,10,131,0.16)' },
  optionText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  optionTextOn: { fontFamily: font.bodyBold, color: fastQue.text },
  submit: { marginTop: space[2] },
  done: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.success, marginVertical: space[3] },
});
