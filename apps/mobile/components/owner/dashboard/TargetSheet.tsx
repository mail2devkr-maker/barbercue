import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { dailyRevenueTargetSchema } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../../lib/api';
import { font, fontSize, lineHeightFor } from '../../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { InlineError, PremiumButton, PremiumTextField } from '../../ui';
import { salonPath } from './data';
import { DetailSheet, useSay } from './parts';

/** Sets, changes or removes how much the shop wants to record per day. */
export function TargetSheet({ salonId, current, onClose, onSaved }: { salonId: string; current: number | null; onClose: () => void; onSaved: (target: number | null) => void }) {
  const styles = useThemedStyles(makeStyles);
  const { say } = useSay();
  const [value, setValue] = useState(current ? String(current) : '');
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(target: number | null) {
    const parsed = dailyRevenueTargetSchema.safeParse({ dailyRevenueTarget: target });
    if (!parsed.success) { setError(say('Write an amount from 1 to 1,00,00,000.', '1 से 1,00,00,000 तक की रकम लिखें।')); return; }
    setError(null);
    setBusy(target === null ? 'remove' : 'save');
    try {
      const saved = await apiFetch<{ dailyRevenueTarget: number | null }>(salonPath(salonId, 'revenue-target'), { method: 'PATCH', body: JSON.stringify(parsed.data) });
      onSaved(saved.dailyRevenueTarget);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : say('Could not save the target. Try again.', 'लक्ष्य सहेजा नहीं जा सका। फिर कोशिश करें।'));
      setBusy(null);
    }
  }

  return (
    <DetailSheet visible title={say('Daily revenue target', 'रोज़ की आय का लक्ष्य')} onClose={onClose}>
      <Text style={styles.text}>{say('How much do you want to record each day? The dashboard compares it with the payments your shop records today, after refunds.', 'आप रोज़ कितनी आय दर्ज करना चाहते हैं? डैशबोर्ड इसे आज दर्ज भुगतान (रिफ़ंड घटाकर) से मिलाता है।')}</Text>
      {error ? <InlineError message={error} /> : null}
      <PremiumTextField accessibilityLabel={say('Daily target amount', 'रोज़ के लक्ष्य की रकम')} value={value} onChangeText={(text) => setValue(text.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" maxLength={11} placeholder="20000" />
      <PremiumButton title={say('Save target', 'लक्ष्य सहेजें')} loading={busy === 'save'} disabled={busy !== null} onPress={() => void save(value.trim() ? Number(value) : 0)} />
      {current ? <PremiumButton title={say('Remove target', 'लक्ष्य हटाएँ')} variant="quiet" loading={busy === 'remove'} disabled={busy !== null} onPress={() => void save(null)} /> : null}
    </DetailSheet>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  text: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
});
