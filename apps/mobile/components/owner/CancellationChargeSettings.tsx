import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { cancellationChargeSettingsSchema, type CancellationChargeSettingsDto, readsHindi } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, radius, space } from '../../lib/theme';
import { Button } from '../ui';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';

/** App twin of the website's CancellationChargeSettings. */
export function CancellationChargeSettings({ salonId }: { salonId: string }) {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const path = `dashboard/salons/${salonId}/cancellation-charges`;
  const [enabled, setEnabled] = useState(false);
  const [chargeType, setChargeType] = useState<CancellationChargeSettingsDto['chargeType'] | null>(null);
  const [late, setLate] = useState('0');
  const [noShow, setNoShow] = useState('0');
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<CancellationChargeSettingsDto>(path)
      .then((s) => {
        if (!active || !s?.chargeType) return;
        setEnabled(s.enabled);
        setChargeType(s.chargeType);
        setLate(String(s.lateCancellationValue));
        setNoShow(String(s.noShowValue));
      })
      .catch((err) => { if (active) setMessage(err instanceof ApiError ? err.message : 'Could not load this setting.'); });
    return () => { active = false; };
  }, [path]);

  async function save() {
    const parsed = cancellationChargeSettingsSchema.safeParse({ enabled, chargeType, lateCancellationValue: Number(late), noShowValue: Number(noShow) });
    if (!parsed.success) return setMessage(hi ? hiText('0 या उससे ज़्यादा रकम डालें (प्रतिशत 100 से ज़्यादा नहीं)।') : 'Enter amounts of 0 or more (a percentage cannot be more than 100).');
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch(path, { method: 'PUT', body: JSON.stringify(parsed.data) });
      setMessage(hi ? hiText('सेव हो गया।') : 'Saved.');
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  if (chargeType === null) return message ? <Text style={styles.muted}>{message}</Text> : null;
  return (
    <View style={styles.stack}>
      <Text style={styles.title}>{hi ? hiText('कैंसलेशन चार्ज') : 'Cancellation charges'}</Text>
      <View style={styles.row}>
        <Switch accessibilityLabel="Charge for late cancellation and no-show" value={enabled} onValueChange={setEnabled} />
        <Text style={styles.muted}>{enabled ? (hi ? hiText('देर से कैंसल और न आने पर चार्ज') : 'Charging for late cancellation and no-show') : (hi ? hiText('ग्राहक से कोई चार्ज नहीं') : 'Customers are not charged')}</Text>
      </View>
      {enabled && (
        <>
          <View style={styles.row}>
            <Button title="%" variant={chargeType === 'PERCENTAGE' ? undefined : 'outline'} onPress={() => setChargeType('PERCENTAGE' as CancellationChargeSettingsDto['chargeType'])} />
            <Button title="₹" variant={chargeType === 'FLAT' ? undefined : 'outline'} onPress={() => setChargeType('FLAT' as CancellationChargeSettingsDto['chargeType'])} />
          </View>
          <Text style={styles.muted}>{hi ? hiText('देर से कैंसल') : 'Late cancellation'}</Text>
          <TextInput accessibilityLabel="Late cancellation charge" value={late} onChangeText={setLate} keyboardType="decimal-pad" style={styles.input} />
          <Text style={styles.muted}>{hi ? hiText('न आने पर') : 'No-show'}</Text>
          <TextInput accessibilityLabel="No-show charge" value={noShow} onChangeText={setNoShow} keyboardType="decimal-pad" style={styles.input} />
        </>
      )}
      <Button title={saving ? '…' : hi ? hiText('सेव करें') : 'Save cancellation charges'} disabled={saving} onPress={() => void save()} />
      {!!message && <Text style={styles.muted}>{message}</Text>}
    </View>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  stack: { gap: space[2], marginTop: space[5] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  title: { fontFamily: font.bodyBold, color: color.ink, fontSize: fontSize.base },
  muted: { fontFamily: font.bodyRegular, color: color.muted, fontSize: fontSize.sm },
  input: { borderWidth: 1, borderColor: color.border, borderRadius: radius.sm, padding: space[3], color: color.ink },
});
