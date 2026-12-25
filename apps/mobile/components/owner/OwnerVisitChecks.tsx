import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, formatZonedDateTime, readsHindi, type Language, type VisitAnswerDto, type VisitCheckDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { dateLocaleFor } from '../../lib/date-locale';
import { hiText } from '../../lib/hi-text';
import { newIdempotencyKey } from '../../lib/idempotency';
import { getRealtimeSocket } from '../../lib/realtime';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { PremiumButton, PremiumCard } from '../ui';

const SHORT = 3;

const EN = {
  title: 'Did these customers come?',
  sub: 'These appointments are over but were never closed. One tap keeps your visits and earnings right.',
  yes: 'Yes, came',
  no: 'Did not come',
  charge: 'This counts as a no-show. Charge under your shop rules:',
  confirm: 'Confirm: did not come',
  back: 'Go back',
  savedYes: 'Saved: came',
  savedNo: 'Saved: did not come',
  change: 'Change',
  less: 'Show less',
  all: 'Show all',
  failed: 'Could not save your answer. Please try again.',
};
const HI: typeof EN = {
  title: 'क्या ये ग्राहक आए थे?',
  sub: 'इन अपॉइंटमेंट का समय निकल गया, पर इन्हें बंद नहीं किया गया। एक टैप से आपकी विज़िट और कमाई सही रहेगी।',
  yes: 'हाँ, आए थे',
  no: 'नहीं आए',
  charge: 'यह नो-शो गिना जाएगा। आपकी दुकान के नियम से शुल्क:',
  confirm: 'पक्का: नहीं आए',
  back: 'वापस',
  savedYes: 'सेव हुआ: आए थे',
  savedNo: 'सेव हुआ: नहीं आए',
  change: 'बदलें',
  less: 'कम दिखाएँ',
  all: 'सब दिखाएँ',
  failed: 'आपका जवाब सेव नहीं हुआ। फिर कोशिश करें।',
};

/**
 * The app's side of the website's VisitChecks card: past appointments nobody closed, answered with one tap.
 * Shows nothing when there is nothing to answer or the list cannot be read.
 */
export function OwnerVisitChecks({ salonId, language, onAnswered }: { salonId: string; language: Language; onAnswered?: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const copy = readsHindi(language) ? hiText(HI) : EN;
  const [rows, setRows] = useState<VisitCheckDto[]>([]);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const mine = useRef(new Set<string>());
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  // Coming back to the screen starts over: what was answered before is gone from the list.
  useFocusEffect(
    useCallback(() => {
      let left = false;
      apiFetch<VisitCheckDto[]>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.visitChecks}`)
        .then((next) => {
          if (left) return;
          mine.current.clear();
          setAnswers({});
          setAsking(null);
          setError(null);
          setRows(next);
        })
        .catch(() => {
          if (!left) setRows([]);
        });
      return () => {
        left = true;
      };
    }, [salonId]),
  );

  // Someone else of the shop answered: their row leaves this list too.
  useEffect(() => {
    const socket = getRealtimeSocket();
    const closed = (payload: { salonId: string; bookingId: string }) => {
      if (payload.salonId !== salonId || mine.current.has(payload.bookingId)) return;
      setRows((cur) => cur.filter((row) => row.bookingId !== payload.bookingId));
    };
    socket.on('booking.corrected', closed);
    return () => {
      socket.off('booking.corrected', closed);
    };
  }, [salonId]);

  async function answer(row: VisitCheckDto, came: boolean): Promise<void> {
    setBusy(row.bookingId);
    setError(null);
    // Noted first: the server's realtime message can arrive before its reply and must not remove the row.
    const first = !mine.current.has(row.bookingId);
    mine.current.add(row.bookingId);
    try {
      await apiFetch<VisitAnswerDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.bookings}/${row.bookingId}/${DASHBOARD_PATHS.visit}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: JSON.stringify({ came }),
      });
      setAnswers((cur) => ({ ...cur, [row.bookingId]: came }));
      setAsking(null);
      onAnswered?.();
    } catch (err) {
      if (first) mine.current.delete(row.bookingId);
      setError(err instanceof ApiError ? err.message : copy.failed);
    } finally {
      setBusy(null);
    }
  }

  if (rows.length === 0) return null;
  const when = (row: VisitCheckDto) =>
    formatZonedDateTime(row.slotStart, row.salonTimezone, dateLocaleFor(language), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <PremiumCard style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">{copy.title}</Text>
      <Text style={styles.sub}>{copy.sub}</Text>
      {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      {(all ? rows : rows.slice(0, SHORT)).map((row) => {
        const said = answers[row.bookingId];
        const working = busy === row.bookingId;
        return (
          <View key={row.bookingId} style={styles.row}>
            <Text style={styles.service}>{row.serviceName}</Text>
            <Text style={styles.meta}>
              {[when(row), row.guestName, row.phoneEnding ? `••••${row.phoneEnding}` : null, row.staffName].filter(Boolean).join(' · ')}
            </Text>
            {asking === row.bookingId ? (
              <>
                <Text style={styles.charge}>{`${copy.charge} ${row.currency === 'INR' || !row.currency ? '₹' : `${row.currency} `}${row.charge ?? 0}`}</Text>
                <View style={styles.buttons}>
                  <PremiumButton title={copy.confirm} onPress={() => void answer(row, false)} loading={working} style={styles.button} />
                  <PremiumButton title={copy.back} variant="secondary" onPress={() => setAsking(null)} disabled={working} style={styles.button} />
                </View>
              </>
            ) : said === undefined ? (
              <View style={styles.buttons}>
                <PremiumButton title={copy.yes} onPress={() => void answer(row, true)} loading={working} style={styles.button} />
                <PremiumButton title={copy.no} variant="secondary" onPress={() => (row.charge ? setAsking(row.bookingId) : void answer(row, false))} disabled={working} style={styles.button} />
              </View>
            ) : (
              <View style={styles.answered}>
                <Text style={styles.saved}>{said ? copy.savedYes : copy.savedNo}</Text>
                <PremiumButton title={copy.change} variant="quiet" onPress={() => void answer(row, !said)} loading={working} />
              </View>
            )}
          </View>
        );
      })}
      {rows.length > SHORT && (
        <PremiumButton title={all ? copy.less : `${copy.all} (${rows.length})`} variant="quiet" onPress={() => setAll(!all)} style={styles.more} />
      )}
    </PremiumCard>
  );
}

const makeStyles = ({ fastQue, color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4] },
  title: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: fastQue.text },
  sub: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary, marginTop: 2 },
  error: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.accent, marginTop: space[2] },
  row: { paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fastQue.border },
  service: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  meta: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary, marginTop: 2 },
  charge: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text, marginTop: space[2] },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[3] },
  button: { flexGrow: 1, flexBasis: 130 },
  answered: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[2], marginTop: space[2] },
  saved: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  more: { marginTop: space[2] },
});
