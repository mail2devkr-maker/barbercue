import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, Language, type OwnerGuestCustomersDto } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { dateLocaleFor } from '../../lib/date-locale';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card } from '../ui';
import { VisitFeedback } from './VisitFeedback';

const STEP = 20;

/**
 * Website parity (GuestCustomersPanel.tsx): Live Queue customers who have no FastQue account (QR guests and people added
 * at the counter), listed by the phone they gave, with the same new / repeat / frequent markers.
 */
export function GuestCustomersPanel({ salonId, refreshing }: { salonId: string; refreshing: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = language === Language.HI;
  const [data, setData] = useState<OwnerGuestCustomersDto | null>(null);
  const [shown, setShown] = useState(STEP);

  useEffect(() => {
    let cancelled = false;
    apiFetch<OwnerGuestCustomersDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.customers}/guests`)
      .then((r) => { if (!cancelled) setData(r); })
      .catch(() => undefined); // staff without access, or offline: the list above still works
    return () => { cancelled = true; };
  }, [salonId, refreshing]);

  if (!data?.items?.length) return null;
  const segments: Record<string, string> = { new: t.segmentNew, repeat: t.segmentRepeat, frequent: t.segmentFrequent };
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{hi ? 'बिना अकाउंट वाले लाइव कतार ग्राहक' : 'Live Queue customers without an account'}</Text>
      <Text style={styles.muted}>{hi
        ? 'जो आपका QR स्कैन करके जुड़े या काउंटर पर जोड़े गए। उनके दिए फ़ोन नंबर से दिखते हैं।'
        : 'People who joined by scanning your QR or were added at the counter. Listed by the phone number they gave.'}</Text>
      {data.items.slice(0, shown).map((g) => (
        <Card key={g.phone} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.title}>{`${g.name ?? (hi ? 'नाम नहीं दिया' : 'No name given')} · ${g.phone}`}</Text>
            {g.segment ? <Text style={styles.badge}>{segments[g.segment] ?? g.segment}</Text> : null}
          </View>
          <Text style={styles.muted}>
            {hi ? `${g.totalVisits} में से ${g.completedVisits} विज़िट पूरी` : `${g.completedVisits} completed of ${g.totalVisits} visit${g.totalVisits === 1 ? '' : 's'}`}
            {' · '}
            {g.joinedVia === 'QR_GUEST' ? (hi ? 'QR से जुड़े' : 'Joined by QR') : hi ? 'दुकान ने जोड़ा' : 'Added by shop'}
            {' · '}
            {new Date(g.lastVisitAt).toLocaleDateString(dateLocaleFor(language), { year: 'numeric', month: 'short', day: 'numeric' })}
          </Text>
          <VisitFeedback feedback={g.feedback} phone={g.phone} customerName={g.name} language={language} />
        </Card>
      ))}
      {data.items.length > shown && <Button title={t.loadMore} variant="outline" onPress={() => setShown(shown + STEP)} />}
    </View>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  section: { marginTop: space[4], marginBottom: space[6], gap: space[2] },
  heading: { fontFamily: font.displaySemiBold, fontSize: fontSize.base, color: color.ink },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted },
  card: { gap: space[2] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space[2] },
  title: { flex: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  badge: { fontFamily: font.bodyBold, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', color: color.muted },
});
