import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, StaffMemberStatus, createQueueCustomerSchema, type DashboardQueueDto, type QueueEntryDetailDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../../lib/api';
import { newIdempotencyKey } from '../../../lib/idempotency';
import { font, fontSize, lineHeightFor, radius, space } from '../../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { InlineError, PremiumButton, PremiumTextField } from '../../ui';
import { salonPath } from './data';
import { DetailSheet, TextLink, useSay } from './parts';

/**
 * "Add walk-in": the website's "New Live Queue customer" form (NewQueueCustomerDialog.tsx) over the same
 * endpoint. The phone number is only sent when the customer agreed to be contacted.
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
  const [pickersFailed, setPickersFailed] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [serviceId, setServiceId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  // The same details sent again (after a lost reply) carry the same key, so nobody is added twice.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<DashboardQueueDto>(salonPath(salonId, DASHBOARD_PATHS.queue))
      .then((next) => { if (!cancelled) setSnapshot(next); })
      .catch(() => { if (!cancelled) setPickersFailed(true); });
    return () => { cancelled = true; };
  }, [salonId]);

  async function submit() {
    setError(null);
    if (!name.trim()) { setError(say('Write the customer’s name.', 'ग्राहक का नाम लिखें।')); return; }
    if (phone.trim() && !consent) { setError(say('Tick the box if the customer agreed to be contacted, or remove the number.', 'ग्राहक ने संपर्क की सहमति दी हो तो बॉक्स चुनें, नहीं तो नंबर हटा दें।')); return; }
    const parsed = createQueueCustomerSchema.safeParse({
      name,
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      contactConsent: phone.trim() ? consent : false,
      ...(serviceId ? { serviceId } : {}),
      ...(staffId ? { preferredStaffId: staffId } : {}),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.path[0] === 'phone'
        ? say('Check the mobile number.', 'मोबाइल नंबर जाँचें।')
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
    setAdded(null); setName(''); setPhone(''); setConsent(false); setServiceId(''); setStaffId('');
  }

  const barbers = (snapshot?.staffRoster ?? []).filter((s) => s.status === StaffMemberStatus.ACTIVE);
  const services = snapshot?.services ?? [];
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
          {phone.trim() ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent((v) => !v)} style={styles.check}>
              <View style={[styles.box, consent && styles.boxOn]}>{consent ? <Text style={styles.tick}>✓</Text> : null}</View>
              <Text style={styles.checkText}>{say('The customer agreed that the shop may save their number and contact them about this visit.', 'ग्राहक ने इस विज़िट के बारे में संपर्क के लिए नंबर सहेजने की सहमति दी है।')}</Text>
            </Pressable>
          ) : null}
          {services.length > 0 ? (
            <>
              <Text style={styles.label}>{say('Service', 'सेवा')}</Text>
              <View accessibilityRole="radiogroup" style={styles.options}>
                {option('later', say('Choose later', 'बाद में चुनें'), serviceId === '', () => setServiceId(''))}
                {services.map((s) => option(s.id, s.name, serviceId === s.id, () => setServiceId(s.id)))}
              </View>
              <Text style={styles.muted}>{say('Needed before a barber can be assigned automatically.', 'बार्बर अपने आप असाइन होने के लिए सेवा ज़रूरी है।')}</Text>
            </>
          ) : null}
          {barbers.length > 0 ? (
            <>
              <Text style={styles.label}>{say('Preferred barber (optional)', 'पसंदीदा बार्बर (वैकल्पिक)')}</Text>
              <View accessibilityRole="radiogroup" style={styles.options}>
                {option('any', say('Any available barber', 'कोई भी उपलब्ध बार्बर'), staffId === '', () => setStaffId(''))}
                {barbers.map((s) => option(s.id, s.displayName, staffId === s.id, () => setStaffId(s.id)))}
              </View>
            </>
          ) : null}
          {pickersFailed ? <Text style={styles.muted}>{say('Services could not be loaded. You can still add the customer and choose the service in Live Queue.', 'सेवाएँ लोड नहीं हुईं। ग्राहक को अभी जोड़ सकते हैं और सेवा लाइव कतार में चुन सकते हैं।')}</Text> : null}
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
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: fastQue.border },
  optionOn: { borderColor: fastQue.pink, backgroundColor: resolved === 'light' ? 'rgba(209,8,111,0.08)' : 'rgba(242,10,131,0.16)' },
  optionText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  optionTextOn: { fontFamily: font.bodyBold, color: fastQue.text },
  submit: { marginTop: space[2] },
  done: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.success, marginVertical: space[3] },
});
