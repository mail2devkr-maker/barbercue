import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { addDays, monthStart, validateRange, inclusiveDays } from '../../../lib/revenue-report';
import { rangeLabel } from '../../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, space } from '../../../lib/theme';
import { ON_ACCENT, useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { PremiumButton } from '../../ui';
import { DetailSheet, useSay } from './parts';

/** A month grid: tap the first day, then the last day. Days after today cannot be chosen. */
export function RangeSheet({ today, initial, onClose, onChoose }: { today: string; initial: { from: string; to: string } | null; onClose: () => void; onChoose: (range: { from: string; to: string }) => void }) {
  const styles = useThemedStyles(makeStyles);
  const { say, locale } = useSay();
  const [from, setFrom] = useState<string | null>(initial?.from ?? null);
  const [to, setTo] = useState<string | null>(initial?.to ?? null);
  const [month, setMonth] = useState(monthStart(initial?.to ?? today));

  const cells = useMemo(() => {
    const lead = new Date(`${month}T00:00:00Z`).getUTCDay();
    const next = monthStart(addDays(month, 32));
    const days = inclusiveDays(month, next) - 1;
    const list: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => addDays(month, i))];
    while (list.length % 7) list.push(null);
    return Array.from({ length: list.length / 7 }, (_, w) => list.slice(w * 7, w * 7 + 7));
  }, [month]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 1, 1 + i)).toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' })), [locale]);

  function tap(day: string) {
    if (!from || to || day < from) { setFrom(day); setTo(null); return; }
    setTo(day);
  }
  const range = from ? { from, to: to ?? from } : null;
  const tooLong = range !== null && validateRange(range.from, range.to) === 'TOO_LONG';
  const canGoOn = monthStart(addDays(month, 32)) <= today;

  return (
    <DetailSheet visible title={say('Choose dates', 'तारीखें चुनें')} onClose={onClose}>
      <Text style={styles.hint}>{range ? rangeLabel(range.from, range.to, locale) : say('Tap the first day, then the last day.', 'पहला दिन दबाएँ, फिर आख़िरी दिन।')}</Text>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={say('Previous month', 'पिछला महीना')} onPress={() => setMonth(monthStart(addDays(month, -1)))} style={styles.arrow}><Text style={styles.arrowText}>‹</Text></Pressable>
        <Text style={styles.month}>{new Date(`${month}T00:00:00Z`).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={say('Next month', 'अगला महीना')} accessibilityState={{ disabled: !canGoOn }} disabled={!canGoOn} onPress={() => setMonth(monthStart(addDays(month, 32)))} style={[styles.arrow, !canGoOn && styles.off]}><Text style={styles.arrowText}>›</Text></Pressable>
      </View>
      <View>
        <View style={styles.week}>{weekdays.map((d, i) => <Text key={i} style={styles.weekday}>{d}</Text>)}</View>
        {cells.map((week, w) => (
          <View key={w} style={styles.week}>
            {week.map((day, i) => {
              if (!day) return <View key={i} style={styles.day} />;
              const off = day > today;
              const edge = day === range?.from || day === range?.to;
              const inside = range !== null && day > range.from && day < range.to;
              return (
                <Pressable key={day} accessibilityRole="button" accessibilityLabel={rangeLabel(day, day, locale)} accessibilityState={{ selected: edge || inside, disabled: off }} disabled={off} onPress={() => tap(day)} style={[styles.day, inside && styles.inside, edge && styles.edge, off && styles.off]}>
                  <Text style={[styles.dayText, edge && styles.edgeText]}>{Number(day.slice(8))}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {tooLong ? <Text style={styles.error}>{say('Choose at most 366 days.', 'ज़्यादा से ज़्यादा 366 दिन चुनें।')}</Text> : null}
      <PremiumButton title={say('Show these dates', 'ये तारीखें दिखाएँ')} disabled={!range || tooLong} onPress={() => { if (range) onChoose(range); }} />
    </DetailSheet>
  );
}

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => StyleSheet.create({
  hint: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text, textAlign: 'center' },
  head: { flexDirection: 'row', alignItems: 'center' },
  arrow: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 26, lineHeight: 30, color: fastQue.text },
  month: { flex: 1, textAlign: 'center', fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: 24, color: fastQue.textMuted },
  day: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontFamily: font.bodyMedium, fontSize: fontSize.base, color: fastQue.text },
  inside: { backgroundColor: resolved === 'light' ? 'rgba(209,8,111,0.10)' : 'rgba(242,10,131,0.18)' },
  edge: { backgroundColor: '#d1086f', borderRadius: 12 },
  edgeText: { fontFamily: font.bodyBold, color: ON_ACCENT },
  off: { opacity: 0.35 },
  error: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.error, marginVertical: space[1] },
});
