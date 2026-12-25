import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AvailabilitySlotDto, OperatingHoursDto } from '@barbercue/shared';
import { clockTime } from '../../lib/owner-dashboard';
import { addDays } from '../../lib/revenue-report';
import { font, fontSize, lineHeightFor, radius, space } from '../../lib/theme';
import { ON_ACCENT, useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { TextLink, useSay } from './dashboard/parts';

/** The server offers times for today and the 30 days after it (MAX_BOOKING_DAYS_AHEAD). */
export const BOOKING_DAYS_AHEAD = 30;

/**
 * `slots` null = no service chosen yet, 'loading' = being fetched. Dates and times are the shop's own.
 * Only free times can be chosen. With `staffName`, that person's taken times stay visible as "Busy" and say so when tapped.
 */
export function BookingTimePicker({ today, date, onDate, hours, slots, value, onChange, timeZone, staffName }: {
  today: string;
  date: string;
  onDate: (date: string) => void;
  hours: OperatingHoursDto[];
  slots: AvailabilitySlotDto[] | 'loading' | 'failed' | null;
  value: string;
  onChange: (slotStart: string) => void;
  timeZone: string;
  staffName: string | null;
}) {
  const styles = useThemedStyles(makeStyles);
  const { say, locale } = useSay();
  const [busyTap, setBusyTap] = useState<string | null>(null);
  useEffect(() => setBusyTap(null), [slots]);
  const days = useMemo(() => Array.from({ length: BOOKING_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i)), [today]);
  const text = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { ...options, timeZone: 'UTC' });
  const closed = (day: string) => hours.find((h) => h.dayOfWeek === new Date(`${day}T00:00:00Z`).getUTCDay())?.isClosed === true;

  const free = Array.isArray(slots) ? slots.filter((slot) => slot.available) : [];
  // Taken times of the chosen person are shown, never offered. Any other taken time is left out.
  const shown = Array.isArray(slots) ? slots.filter((slot) => slot.available || (staffName && slot.staffBusy)) : [];
  const busy = shown.find((slot) => !slot.available && slot.slotStart === busyTap);
  const hourOf = (iso: string) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso)));
  const parts = [
    { name: say('Morning', 'सुबह'), slots: shown.filter((s) => hourOf(s.slotStart) < 12) },
    { name: say('Afternoon', 'दोपहर'), slots: shown.filter((s) => hourOf(s.slotStart) >= 12 && hourOf(s.slotStart) < 17) },
    { name: say('Evening', 'शाम'), slots: shown.filter((s) => hourOf(s.slotStart) >= 17) },
  ].filter((part) => part.slots.length > 0);
  const chosen = free.find((slot) => slot.slotStart === value);
  const nextOpen = days.find((day) => day > date && !closed(day));

  return (
    <View>
      <Text style={styles.date}>{text(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="radiogroup" accessibilityLabel={say('Appointment date', 'अपॉइंटमेंट की तारीख')} contentContainerStyle={styles.days}>
        {days.map((day, i) => {
          const on = day === date;
          const shut = closed(day);
          return (
            <Pressable
              key={day}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: shut }}
              accessibilityLabel={`${text(day, { weekday: 'long', day: 'numeric', month: 'long' })}${shut ? `, ${say('closed', 'बंद')}` : ''}`}
              disabled={shut}
              onPress={() => onDate(day)}
              style={[styles.day, on && styles.on, shut && styles.shut]}
            >
              <Text style={[styles.dayTop, on && styles.onText]}>{i === 0 ? say('Today', 'आज') : text(day, { weekday: 'short' })}</Text>
              <Text style={[styles.dayNumber, on && styles.onText]}>{Number(day.slice(8))}</Text>
              <Text style={[styles.dayTop, on && styles.onText]}>{shut ? say('Closed', 'बंद') : text(day, { month: 'short' })}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {slots === null ? <Text style={styles.note}>{say('Choose at least one service to see free times.', 'खाली समय देखने के लिए कम से कम एक सेवा चुनें।')}</Text>
        : slots === 'loading' ? <Text style={styles.note}>{say('Loading free times…', 'खाली समय लोड हो रहे हैं…')}</Text>
        : slots === 'failed' ? <Text style={styles.note}>{say('The times did not load. Choose the day again to retry.', 'समय लोड नहीं हुए। फिर कोशिश के लिए दिन दोबारा चुनें।')}</Text>
        : free.length === 0 ? (
          <>
            <Text style={styles.note}>{closed(date) ? say('The shop is closed on this day.', 'इस दिन दुकान बंद है।') : staffName
              ? shown.length > 0 ? say(`${staffName} is busy all day. Try another day or staff member.`, `${staffName} पूरे दिन व्यस्त हैं। दूसरा दिन या स्टाफ़ चुनें।`) : say(`${staffName} has no working time left on this day. Try another day or staff member.`, `इस दिन ${staffName} का कोई काम का समय बाकी नहीं है। दूसरा दिन या स्टाफ़ चुनें।`)
              : say('No staff member is free on this day. Try another day.', 'इस दिन कोई स्टाफ़ खाली नहीं है। दूसरा दिन चुनें।')}</Text>
            {nextOpen ? <TextLink title={`${say('Try', 'देखें')} ${text(nextOpen, { weekday: 'short', day: 'numeric', month: 'short' })}`} onPress={() => onDate(nextOpen)} /> : null}
          </>
        ) : (
          <View accessibilityRole="radiogroup" accessibilityLabel={say('Free times', 'खाली समय')}>
            {shown.length > free.length ? <Text style={styles.note}>{say(`${staffName} is already busy at the grey times.`, `ग्रे समय पर ${staffName} पहले से व्यस्त हैं।`)}</Text> : null}
            {parts.map((part) => (
              <View key={part.name}>
                <Text style={styles.part}>{part.name}</Text>
                <View style={styles.times}>
                  {part.slots.map((slot) => {
                    const on = slot.slotStart === value;
                    const label = clockTime(slot.slotStart, timeZone, locale);
                    if (!slot.available) return (
                      <Pressable key={slot.slotStart} accessibilityRole="button" accessibilityLabel={say(`${label}, ${staffName} is busy`, `${label}, ${staffName} व्यस्त हैं`)} onPress={() => { onChange(''); setBusyTap(slot.slotStart); }} style={[styles.time, styles.busy]}>
                        <Text style={[styles.timeText, styles.busyText]}>{label}</Text>
                        <Text style={styles.busyWord}>{say('Busy', 'व्यस्त')}</Text>
                      </Pressable>
                    );
                    return (
                      <Pressable key={slot.slotStart} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={() => { setBusyTap(null); onChange(slot.slotStart); }} style={[styles.time, on && styles.on]}>
                        <Text style={[styles.timeText, on && styles.onText]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
            {busy ? <Text accessibilityLiveRegion="polite" style={styles.busyNote}>{say(`${staffName} is busy between ${clockTime(busy.slotStart, timeZone, locale)} and ${clockTime(busy.slotEnd, timeZone, locale)}. Choose another time or staff member.`, `${staffName} ${clockTime(busy.slotStart, timeZone, locale)} से ${clockTime(busy.slotEnd, timeZone, locale)} के बीच व्यस्त हैं। दूसरा समय या स्टाफ़ चुनें।`)}</Text> : null}
            {chosen ? <Text style={styles.chosen}>{`✓  ${text(date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${clockTime(chosen.slotStart, timeZone, locale)} – ${clockTime(chosen.slotEnd, timeZone, locale)}`}</Text> : null}
          </View>
        )}
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  date: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  days: { gap: space[2], paddingVertical: space[2] },
  day: { width: 62, paddingVertical: 6, alignItems: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: fastQue.border },
  dayTop: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 18, color: fastQue.textSecondary },
  dayNumber: { fontFamily: font.bodyBold, fontSize: 20, lineHeight: 27, color: fastQue.text },
  shut: { opacity: 0.4 },
  on: { backgroundColor: '#d1086f', borderColor: '#d1086f' },
  onText: { color: ON_ACCENT, fontFamily: font.bodyBold },
  note: { marginTop: space[1], fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
  part: { marginTop: space[2], marginBottom: 6, fontFamily: font.bodySemiBold, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  time: { width: '30.5%', minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: fastQue.border },
  timeText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  busy: { borderStyle: 'dashed', paddingVertical: 4 },
  busyText: { lineHeight: 20, color: fastQue.textMuted, textDecorationLine: 'line-through' },
  busyWord: { fontFamily: font.bodyMedium, fontSize: 11, lineHeight: 15, color: fastQue.textMuted },
  busyNote: { marginTop: space[3], fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.error },
  chosen: { marginTop: space[3], fontFamily: font.bodyBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
});
