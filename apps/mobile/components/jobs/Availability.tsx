import { Pressable, View } from 'react-native';
import { TALENT_AVAILABILITY } from '@barbercue/shared';
import { useTalentCopy, word } from '../../lib/talent';
import { base, Chip, Row, Txt } from '../owner/kit';

/** Tap-to-choose words. */
export function Picks({ label, options, value, onToggle }: { label: string; options: { id: string; label: string }[]; value: string[]; onToggle: (id: string) => void }) {
  return (
    <View style={base.gap}>
      <Txt kind="strong">{label}</Txt>
      <Row>{options.map((o) => {
        const on = value.includes(o.id);
        return <Pressable key={o.id} hitSlop={6} onPress={() => onToggle(o.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={o.label}><Chip tone={on ? 'ok' : 'plain'} text={`${on ? '✓ ' : ''}${o.label}`} /></Pressable>;
      })}</Row>
    </View>
  );
}
/** "Not looking" excludes every other choice. */
export function AvailabilityPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t, hi } = useTalentCopy();
  return (
    <Picks label={t('availability')} options={TALENT_AVAILABILITY.map((a) => ({ id: a, label: word(a, hi) }))} value={value} onToggle={(a) => {
      const on = value.includes(a);
      onChange(a === 'NOT_LOOKING' ? (on ? [] : [a]) : on ? value.filter((x) => x !== a) : [...value.filter((x) => x !== 'NOT_LOOKING'), a]);
    }} />
  );
}
