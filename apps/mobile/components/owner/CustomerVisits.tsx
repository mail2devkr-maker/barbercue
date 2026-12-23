import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, Language, formatMoney, type OwnerCustomerHistoryEntryDto, type OwnerCustomerHistoryPageDto, readsHindi } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { dateLocaleFor } from '../../lib/date-locale';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card, InlineError } from '../ui';
import { VisitFeedback } from './VisitFeedback';
import { hiText } from '../../lib/hi-text';

const SOURCE: Record<OwnerCustomerHistoryEntryDto['source'], { en: string; hi: string }> = {
  ONLINE_BOOKING: { en: 'Online booking', hi: 'ऑनलाइन बुकिंग' },
  IN_SHOP_APPOINTMENT: { en: 'In-shop appointment', hi: 'दुकान में अपॉइंटमेंट' },
  LIVE_QUEUE: { en: 'Live Queue', hi: 'लाइव कतार' },
};

/** Website parity (CustomerVisitHistory.tsx): this customer's visits at the shop, newest first, with their feedback. */
export function CustomerVisits({ salonId, customerId, phone }: { salonId: string; customerId: string; phone?: string | null }) {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const [page, setPage] = useState<OwnerCustomerHistoryPageDto | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  const load = useCallback(async (cursor?: string) => {
    const mine = ++run.current;
    setBusy(true);
    setError(null);
    const query = new URLSearchParams({ limit: '20' });
    if (cursor) query.set('cursor', cursor);
    try {
      const next = await apiFetch<OwnerCustomerHistoryPageDto>(
        `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.customers}/${customerId}/history?${query}`,
      );
      if (mine === run.current) setPage((old) => (cursor && old ? { ...next, items: [...old.items, ...next.items] } : next));
    } catch (err) {
      // The server answers 404 when the account has no visits at this shop.
      if (mine === run.current && !(err instanceof ApiError && err.status === 404)) {
        setError(hi ? hiText('विज़िट लोड नहीं हो सकीं।') : "Could not load this customer's visits.");
      }
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }, [salonId, customerId, hi]);

  useEffect(() => {
    void load();
    return () => { run.current += 1; };
  }, [load]);

  const items = page?.items ?? [];
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{hi ? hiText('विज़िट का इतिहास') : 'Visit history'}</Text>
      {error && <InlineError message={error} />}
      {items.length === 0 && !error && (
        <Text style={styles.muted}>{busy ? t.loading : hi ? hiText('अभी कोई विज़िट दर्ज नहीं है।') : 'No visits recorded at your shop yet.'}</Text>
      )}
      {items.map((v) => (
        <Card key={`${v.source}-${v.id}`} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.title}>{v.serviceNames.join(' + ') || (hi ? hiText('सेवा नहीं चुनी') : 'Service not selected')}</Text>
            <Text style={styles.badge}>{v.status.replace(/_/g, ' ')}</Text>
          </View>
          <Text style={styles.muted}>
            {[
              hi ? hiText(SOURCE[v.source].hi) : SOURCE[v.source].en,
              new Date(v.occurredAt).toLocaleString(dateLocaleFor(language), { timeZone: page?.salonTimezone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
              v.staffName,
            ].filter(Boolean).join(' · ')}
          </Text>
          {v.invoices.map((i) => (
            <Text key={i.id} style={styles.muted}>
              {`${hi ? hiText('बिल') : 'Invoice'} ${i.number}${i.status === 'VOID' ? (hi ? hiText(' (रद्द)') : ' (void)') : ''} · ${formatMoney(Number(i.total), i.currency)}`}
            </Text>
          ))}
          <VisitFeedback feedback={v.feedback} phone={phone} customerName={v.recordedName} language={language} />
        </Card>
      ))}
      {page?.nextCursor && <Button title={busy ? t.loading : t.loadMore} variant="outline" loading={busy} onPress={() => void load(page.nextCursor ?? undefined)} />}
    </View>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  section: { marginTop: space[5], marginBottom: space[6], gap: space[3] },
  heading: { fontFamily: font.displaySemiBold, fontSize: fontSize.base, color: color.ink },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted },
  card: { gap: space[2] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space[2] },
  title: { flex: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  badge: { fontFamily: font.bodyBold, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', color: color.muted },
});
