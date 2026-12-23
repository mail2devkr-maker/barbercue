import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DASHBOARD_PATHS,
  Language,
  type OwnerOverviewDto,
  type PeriodComparisonDto,
  readsHindi,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { font, fontSize, space } from '../../lib/theme';
import { Card, InlineError } from '../ui';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';

/**
 * Website parity for apps/web/components/owner/OwnerOverview.tsx: the same cards in the same order
 * from the same server numbers (GET .../overview) - the numbers at a glance, Revenue overview with
 * Daily/Weekly/Monthly, Live Queue, Top services, Staff performance, Cancellations and Today's
 * schedule - with the website's wording. Read-only; money is what the shop recorded as received.
 */
type RevenueView = 'daily' | 'weekly' | 'monthly';

function money(value: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency ?? 'INR', maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${currency ?? ''} ${Math.round(value)}`.trim();
  }
}

function compact(value: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency ?? 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(value);
  } catch {
    return String(Math.round(value));
  }
}

function pointLabel(iso: string, view: RevenueView): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return view === 'monthly'
    ? date.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' })
    : date.toLocaleString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function timeOf(iso: string, timeZone: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone });
  } catch {
    return '';
  }
}

export function OwnerOverviewPanel({ salonId, language }: { salonId: string; language: Language }) {
  const styles = useThemedStyles(makeStyles);
  const hi = readsHindi(language);
  const [data, setData] = useState<OwnerOverviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<RevenueView>('daily');

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    const load = () =>
      apiFetch<OwnerOverviewDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/overview`)
        .then((d) => { if (!cancelled) { setData(d); setError(null); } })
        .catch((err) => { if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not load the overview.'); });
    void load();
    // Same cadence idea as the website: a quiet refresh keeps the numbers current without a reload.
    const timer = setInterval(() => void load(), 60_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [salonId]);

  const points = useMemo(() => {
    if (!data) return [];
    const series = view === 'daily' ? data.revenue.daily : view === 'weekly' ? data.revenue.weekly : data.revenue.monthly;
    return series.map((p) => ({ label: pointLabel(p.date, view), value: p.amount }));
  }, [data, view]);

  if (error && !data) return <InlineError message={error} />;
  if (!data) return <Text style={styles.muted}>…</Text>;

  const k = data.kpis;
  const qs = data.queueSummary;
  const revenue = data.revenue;
  const cur = data.currency;
  const rangeTotal = points.reduce((sum, p) => sum + p.value, 0);
  const rangeLabel = view === 'daily' ? (hi ? hiText('पिछले 14 दिन') : 'last 14 days') : view === 'weekly' ? (hi ? hiText('हाल के हफ़्ते') : 'recent weeks') : (hi ? hiText('हाल के महीने') : 'recent months');
  const maxPoint = Math.max(1, ...points.map((p) => p.value));
  const rangeNames: Record<RevenueView, string> = { daily: hi ? hiText('रोज़') : 'Daily', weekly: hi ? hiText('साप्ताहिक') : 'Weekly', monthly: hi ? hiText('मासिक') : 'Monthly' };

  const glance: Array<[string, string | number, string]> = [
    [hi ? hiText('लाइव क्यू में इंतज़ार') : 'Waiting in Live Queue', k.waitingInQueue, hi ? hiText('स्टाफ़ का इंतज़ार') : 'Waiting for available staff'],
    [hi ? hiText('अभी सर्विस में') : 'In service now', k.inService, hi ? hiText('सर्विस शुरू') : 'Service started'],
    [hi ? hiText('आज दर्ज आय') : 'Revenue recorded today', revenue.hasRecordedPayments ? money(k.recordedRevenueToday, cur) : '—', revenue.hasRecordedPayments ? `${k.recordedPaymentsToday} ${hi ? hiText('भुगतान') : k.recordedPaymentsToday === 1 ? 'payment' : 'payments'}` : (hi ? hiText('अभी कोई भुगतान दर्ज नहीं') : 'No payments recorded yet')],
    [hi ? hiText('आज की अपॉइंटमेंट') : 'Appointments today', k.appointmentsToday, hi ? hiText('आज के लिए बुक') : 'Booked for today'],
    [hi ? hiText('सर्व किए ग्राहक') : 'Customers served', k.customersServedToday, hi ? hiText('आज पूरे हुए') : 'Finished today'],
    [hi ? hiText('सक्रिय स्टाफ़') : 'Active staff', k.activeStaff, hi ? hiText('ड्यूटी पर') : 'Clocked in'],
    [hi ? hiText('बार्बर उपलब्ध') : 'Barbers available', k.availableBarbers, hi ? hiText('ड्यूटी पर और खाली') : 'On duty and free'],
    [hi ? hiText('बार्बर व्यस्त') : 'Barbers busy', k.busyBarbers, hi ? hiText('ग्राहक के साथ') : 'With a customer'],
    [hi ? hiText('पूरी हुई सर्विस') : 'Services completed', k.completedServicesToday, hi ? hiText('आज') : 'Today'],
    [hi ? hiText('लाइव क्यू सर्विस') : 'Live Queue services', k.completedLiveQueueToday ?? '—', hi ? hiText('आज लाइव क्यू से पूरी') : 'Completed today from Live Queue'],
    [hi ? hiText('बुकिंग सर्विस') : 'Booking services', k.completedBookingToday ?? '—', hi ? hiText('आज बुकिंग से पूरी') : 'Completed today from bookings'],
    [hi ? hiText('आज रद्द') : 'Cancelled today', k.cancelledToday, hi ? hiText('रद्द बुकिंग') : 'Bookings cancelled'],
  ];

  const delta = (c: PeriodComparisonDto, vs: string) => (
    <Text style={styles.foot}>
      {c.changePercent === null ? (hi ? hiText('तुलना के लिए पिछला डेटा नहीं') : 'No earlier data to compare') : `${c.changePercent > 0 ? '▲' : c.changePercent < 0 ? '▼' : '•'} ${Math.abs(c.changePercent)}% ${vs}`}
    </Text>
  );

  const topPerformer = [...data.staffPerformance].sort((a, b) => b.completedLast30Days - a.completedLast30Days)[0];

  return (
    <View style={styles.wrap}>
      {error ? <InlineError message={`${error} ${hi ? hiText('पिछले लोड किए नंबर दिख रहे हैं।') : 'Showing the last loaded numbers.'}`} /> : null}

      <View style={styles.grid}>
        {glance.map(([label, value, foot]) => (
          <View key={label} style={styles.tile}>
            <Text style={styles.tileLabel}>{label}</Text>
            <Text style={styles.tileValue}>{String(value)}</Text>
            <Text style={styles.foot}>{foot}</Text>
          </View>
        ))}
      </View>

      <Card style={styles.card}>
        <Text style={styles.title}>{hi ? hiText('आय का सार') : 'Revenue overview'}</Text>
        <Text style={styles.sub}>{hi ? hiText('दुकान ने जो पैसा मिलना दर्ज किया, दर्ज रिफ़ंड के बाद') : 'Money your shop recorded as received, after recorded refunds'}</Text>
        <View style={styles.tabs}>
          {(['daily', 'weekly', 'monthly'] as const).map((id) => (
            <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: view === id }} onPress={() => setView(id)} style={[styles.chip, view === id && styles.chipOn]}>
              <Text style={[styles.chipText, view === id && styles.chipTextOn]}>{rangeNames[id]}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.tileLabel}>{`${hi ? hiText('दर्ज आय') : 'Recorded revenue'} · ${rangeLabel}`}</Text>
        <Text style={styles.big}>{revenue.hasRecordedPayments ? money(rangeTotal, cur) : '—'}</Text>
        {!revenue.hasRecordedPayments ? (
          <Text style={styles.muted}>
            {hi
              ? hiText('अभी कोई भुगतान दर्ज नहीं है। किसी इनवॉइस पर भुगतान दर्ज करने पर आय यहाँ दिखेगी। पूरी हुई सर्विस या दिखाया गया पेमेंट QR प्राप्त पैसा नहीं गिना जाता।')
              : 'No payments have been recorded yet, so there is no revenue to show. Revenue appears here once you record a payment on an invoice. A completed service or a displayed payment QR is not counted as received.'}
          </Text>
        ) : (
          <View style={styles.bars} accessibilityLabel={`${rangeNames[view]} ${hi ? hiText('दर्ज आय') : 'recorded revenue'}`}>
            {points.map((p, i) => (
              <View key={`${p.label}-${i}`} style={styles.barCol}>
                <View style={[styles.bar, { height: Math.max(3, Math.round((p.value / maxPoint) * 64)) }]} />
                {points.length <= 8 || i % 2 === 0 ? <Text style={styles.barLabel} numberOfLines={1}>{p.label}</Text> : <Text style={styles.barLabel}> </Text>}
              </View>
            ))}
          </View>
        )}
        {revenue.hasRecordedPayments && points.length > 0 ? <Text style={styles.foot}>{`${hi ? hiText('सबसे ऊँचा') : 'Highest'}: ${compact(maxPoint, cur)}`}</Text> : null}
        <View style={styles.pair}>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>{hi ? hiText('इस हफ़्ते दर्ज') : 'This week recorded'}</Text>
            <Text style={styles.tileValue}>{money(revenue.thisWeek.current, cur)}</Text>
            {delta(revenue.thisWeek, hi ? hiText('पिछले हफ़्ते के इन्हीं दिनों से') : 'vs same days last week')}
          </View>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>{hi ? hiText('भुगतान बाकी') : 'Awaiting payment'}</Text>
            <Text style={styles.tileValue}>{money(revenue.unpaidInvoiceTotal, cur)}</Text>
            <Text style={styles.foot}>{`${revenue.unpaidInvoiceCount} ${hi ? hiText('इनवॉइस बाकी') : revenue.unpaidInvoiceCount === 1 ? 'invoice still due' : 'invoices still due'}`}</Text>
          </View>
        </View>
        <View style={styles.pair}>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>{hi ? hiText('आज') : 'Today'}</Text>
            <Text style={styles.tileValue}>{money(revenue.today.current, cur)}</Text>
            {delta(revenue.today, hi ? hiText('कल से') : 'vs yesterday')}
          </View>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>{hi ? hiText('इस महीने') : 'This month'}</Text>
            <Text style={styles.tileValue}>{money(revenue.thisMonth.current, cur)}</Text>
            {delta(revenue.thisMonth, hi ? hiText('पिछले महीने के इन्हीं दिनों से') : 'vs same days last month')}
          </View>
        </View>
        {revenue.estimatedServiceValueToday > 0 ? (
          <Text style={styles.muted}>
            {`${hi ? hiText('आज पूरी हुई सर्विस का सूची-मूल्य अनुमान') : "Estimated value of today's completed services at listed prices"}: ${money(revenue.estimatedServiceValueToday, cur)} — ${hi ? hiText('यह अनुमान है, आय नहीं।') : 'an estimate, not revenue.'}`}
          </Text>
        ) : null}
      </Card>

      <Card style={styles.card}>
        <Text style={styles.title}>{hi ? hiText('लाइव क्यू') : 'Live Queue'}</Text>
        <View style={styles.grid}>
          {([
            [hi ? hiText('इंतज़ार') : 'Waiting', qs.waiting + qs.called],
            [hi ? hiText('असाइन') : 'Assigned', qs.assigned ?? 0],
            [hi ? hiText('सर्विस में') : 'In service', qs.inService],
            [hi ? hiText('पूरी') : 'Completed', qs.completedToday],
            [hi ? hiText('रद्द') : 'Cancelled', qs.cancelledToday + qs.expiredToday],
            [hi ? hiText('नो-शो') : 'No-show', qs.noShowToday],
          ] as Array<[string, number]>).map(([label, value]) => (
            <View key={label} style={styles.tileSmall}>
              <Text style={styles.tileLabel}>{label}</Text>
              <Text style={styles.tileValue}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.muted}>{hi ? hiText('हर व्यक्ति एक बार गिना जाता है: असाइन ग्राहक इंतज़ार में नहीं गिना जाता और बार्बर के सर्विस शुरू करने तक सर्विस में भी नहीं।') : 'Each person is counted once: an assigned customer is not waiting and is not in service until the barber starts the service.'}</Text>
      </Card>

      <Card style={styles.card}>
        <Text style={styles.title}>{hi ? hiText('टॉप सर्विस') : 'Top services'}</Text>
        <Text style={styles.sub}>{hi ? hiText('पिछले 30 दिन') : 'Last 30 days'}</Text>
        {data.topServices.length === 0 ? (
          <Text style={styles.muted}>{hi ? hiText('अभी कोई पूरी सर्विस नहीं। पूरी हुई सर्विस यहाँ लोकप्रियता और दर्ज आय के साथ दिखेंगी।') : 'No completed services yet. Completed services will appear here with their popularity and recorded revenue.'}</Text>
        ) : (
          data.topServices.slice(0, 6).map((s) => (
            <View key={s.serviceId ?? s.name} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.strong} numberOfLines={1}>{s.name}</Text>
                <Text style={styles.muted}>{`${s.completedCount} ${hi ? hiText('पूरी') : 'completed'} · ${s.popularityPercent}%`}</Text>
              </View>
              <Text style={styles.strong}>{s.recordedRevenue > 0 ? money(s.recordedRevenue, cur) : `≈ ${money(s.estimatedValue, cur)}`}</Text>
            </View>
          ))
        )}
      </Card>

      {topPerformer && topPerformer.completedLast30Days > 0 ? (
        <Card style={styles.card}>
          <Text style={styles.title}>{hi ? hiText('टॉप परफ़ॉर्मर') : 'Top performer'}</Text>
          <Text style={styles.sub}>{hi ? hiText('सबसे ज़्यादा पूरी सर्विस · पिछले 30 दिन') : 'Most completed · last 30 days'}</Text>
          <Text style={styles.strong}>{topPerformer.displayName}</Text>
          <Text style={styles.muted}>{`${topPerformer.completedLast30Days} ${hi ? hiText('सर्विस पूरी') : 'services completed'}`}</Text>
        </Card>
      ) : null}

      {data.branches.length > 1 ? (
        <Card style={styles.card}>
          <Text style={styles.title}>{hi ? hiText('टॉप परफ़ॉर्म करने वाली शाखाएँ') : 'Top performing branches'}</Text>
          <Text style={styles.sub}>{hi ? hiText('आज की दर्ज आय · सिर्फ़ आपकी दुकानें') : 'Recorded revenue today · only shops you own'}</Text>
          {data.branches.map((b) => (
            <View key={b.salonId} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.strong} numberOfLines={1}>{b.name}</Text>
                <Text style={styles.muted}>{`${b.waiting} ${hi ? hiText('इंतज़ार') : 'waiting'} · ${b.inService} ${hi ? hiText('सर्विस में') : 'in service'}`}</Text>
              </View>
              <Text style={styles.strong}>{money(b.recordedRevenueToday, b.currency ?? cur)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card style={styles.card}>
        <Text style={styles.title}>{hi ? hiText('रद्दीकरण') : 'Cancellations'}</Text>
        <Text style={styles.sub}>{`${hi ? hiText('पिछले') : 'Last'} ${data.cancellationSummary.windowDays} ${hi ? hiText('दिन') : 'days'}`}</Text>
        {data.cancellationSummary.total === 0 ? (
          <Text style={styles.muted}>{hi ? hiText('कोई रद्दीकरण नहीं। इस अवधि में कुछ रद्द नहीं हुआ।') : 'No cancellations. Nothing was cancelled in this period.'}</Text>
        ) : (
          <>
            <Text style={styles.big}>{data.cancellationSummary.total}</Text>
            {data.cancellationSummary.ratePercent !== null ? <Text style={styles.muted}>{`${data.cancellationSummary.ratePercent}% ${hi ? hiText('बुकिंग रद्द') : 'of bookings cancelled'}`}</Text> : null}
          </>
        )}
      </Card>

      <Card style={styles.card}>
        <Text style={styles.title}>{hi ? hiText('आज का शेड्यूल') : 'Day schedule'}</Text>
        {data.todaysSchedule.length === 0 ? (
          <Text style={styles.muted}>{hi ? hiText('आज कोई अपॉइंटमेंट नहीं।') : 'No appointments today.'}</Text>
        ) : (
          data.todaysSchedule.map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.strong} numberOfLines={1}>{item.customerLabel}</Text>
                <Text style={styles.muted} numberOfLines={1}>{`${item.serviceNames.join(' + ')}${item.staffName ? ` · ${item.staffName}` : ''}`}</Text>
              </View>
              <Text style={styles.small}>{`${timeOf(item.slotStart, data.timezone)} – ${timeOf(item.slotEnd, data.timezone)}`}</Text>
            </View>
          ))
        )}
      </Card>

      <Card style={styles.card}>
        <Text style={styles.title}>{hi ? hiText('स्टाफ़ परफ़ॉर्मेंस') : 'Staff performance'}</Text>
        <Text style={styles.sub}>{hi ? hiText('पूरी सर्विस') : 'Completed services'}</Text>
        {data.staffPerformance.length === 0 ? (
          <Text style={styles.muted}>{hi ? hiText('अभी कोई बार्बर नहीं।') : 'No barbers yet.'}</Text>
        ) : (
          data.staffPerformance.map((s) => (
            <View key={s.staffId} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.strong} numberOfLines={1}>{s.displayName}</Text>
                <Text style={styles.muted}>{`${hi ? hiText('आज') : 'Today'} ${s.completedToday} · ${hi ? hiText('30 दिन') : '30 days'} ${s.completedLast30Days}`}</Text>
              </View>
              <Text style={styles.small}>{money(s.estimatedValueLast30Days, cur)}</Text>
            </View>
          ))
        )}
      </Card>
    </View>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  wrap: { gap: space[3], marginBottom: space[4] },
  card: { gap: space[1] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  tile: { flexBasis: '47%', flexGrow: 1, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, borderRadius: 14, padding: space[3] },
  tileSmall: { flexBasis: '30%', flexGrow: 1, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, borderRadius: 12, padding: space[2] },
  tileLabel: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, color: color.muted },
  tileValue: { fontFamily: font.bodyBold, fontSize: fontSize.lg, color: color.ink, marginTop: 2 },
  foot: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: 2 },
  title: { fontFamily: font.bodyBold, fontSize: fontSize.base, color: color.ink },
  sub: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginBottom: space[1] },
  big: { fontFamily: font.bodyBold, fontSize: fontSize.xl, color: color.ink, marginVertical: space[1] },
  tabs: { flexDirection: 'row', gap: space[2], marginVertical: space[2] },
  chip: { borderWidth: 1, borderColor: color.border, borderRadius: 16, paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: color.surface },
  chipOn: { borderColor: color.accent, backgroundColor: color.accentSoft },
  chipText: { fontFamily: font.bodyMedium, color: color.ink, fontSize: fontSize.xs },
  chipTextOn: { color: color.accent, fontFamily: font.bodyBold },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 92, marginVertical: space[2] },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '70%', borderRadius: 3, backgroundColor: color.accent },
  barLabel: { fontFamily: font.bodyRegular, fontSize: 8, color: color.muted, marginTop: 2 },
  pair: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.border },
  flex: { flex: 1 },
  strong: { fontFamily: font.bodySemiBold, color: color.ink, fontSize: fontSize.sm },
  small: { fontFamily: font.bodyRegular, color: color.ink, fontSize: fontSize.xs },
  muted: { fontFamily: font.bodyRegular, color: color.muted, fontSize: fontSize.xs, marginVertical: space[1] },
});
