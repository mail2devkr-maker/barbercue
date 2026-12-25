import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { OwnerOverviewDto } from '@barbercue/shared';
import { useLanguage } from '../../../lib/language-context';
import {
  compactMoney, elapsedSeries, hourSpan, mixColor, money, periodRange, pointLabel, rangeLabel, suggestionText, topPerformer, versusLabel,
  type PeriodId, type Suggestion,
} from '../../../lib/owner-dashboard';
import { todayInZone } from '../../../lib/revenue-report';
import { font, fontSize, lineHeightFor, space } from '../../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { GradientView, InlineError, Skeleton } from '../../ui';
import type { InsightsState } from './data';
import { InsightSheet, type InsightSheetId } from './InsightSheet';
import { BrandIcon, CardTitle, Change, Chips, DashCard, goodFor, LinkRow, OwnerIcon, StatTile, TextLink, useSay, type OwnerIconName } from './parts';
import { RangeSheet } from './RangeSheet';
import type { DashboardTargets } from './targets';
import { TrendChart } from './TrendChart';

/** The picture beside a suggestion says what it is about. */
const TIP_ICONS: Partial<Record<Suggestion['action'], OwnerIconName>> = { INVOICES: 'receipt', INVENTORY: 'box', BOOKINGS: 'missed', CANCELLATIONS: 'cancel', TEAM: 'group' };

export interface PeriodChoice { id: PeriodId; custom: { from: string; to: string } | null }

export function InsightsTab({ timeZone, state, overview, period, onPeriod, go }: {
  timeZone: string | null;
  state: InsightsState;
  overview: OwnerOverviewDto | null;
  period: PeriodChoice;
  onPeriod: (next: PeriodChoice) => void;
  go: DashboardTargets;
}) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue, resolved } = useThemeTokens();
  const { t } = useLanguage();
  const { say, locale } = useSay();
  const [sheet, setSheet] = useState<InsightSheetId | null>(null);
  const [choosing, setChoosing] = useState(false);
  const { data, loading, problem, message } = state;

  const points = useMemo(
    () => (data ? elapsedSeries(data).map((p) => ({ key: p.key, label: pointLabel(p.key, data.unit, locale), value: p.recordedRevenue })) : []),
    [data, locale],
  );
  const suggestions = useMemo(
    () => (data ? data.recommendations.map((r) => suggestionText(r, data.currency, say)).filter((s): s is Suggestion => s !== null) : []),
    // `say` is new every render but only changes with the language, which `locale` and t follow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, t],
  );
  const best = data ? topPerformer(data.staff) : null;
  const team = data ? data.staff.filter((s) => s.staffId !== null && s.current).length : 0;
  const peak = data ? data.byHour.reduce<{ hour: number; visits: number } | null>((top, h) => (!top || h.visits > top.visits ? h : top), null) : null;
  const range = timeZone ? periodRange(period.id, timeZone, period.custom) : null;
  const cur = data?.currency ?? overview?.currency ?? null;
  // The bar compares services with each other but still shows a share: a full bar is half of all services or more.
  const fullShare = Math.max(50, data?.services.top[0]?.sharePercent ?? 0);
  const width = useWindowDimensions().width;
  const tip = suggestions[0];
  const analyticsTitle = say('Full business analytics', 'पूरा बिज़नेस एनालिटिक्स');

  return (
    <View style={styles.wrap}>
      <DashCard>
        <CardTitle
          icon="chart"
          title={say('Business performance', 'बिज़नेस का प्रदर्शन')}
          right={data ? (
            <Pressable accessibilityRole="button" accessibilityLabel={say('Payments, bills and estimates', 'भुगतान, बिल और अनुमान')} hitSlop={10} onPress={() => setSheet('revenue')}>
              <OwnerIcon name="info" size={24} color={fastQue.text} />
            </Pressable>
          ) : undefined}
        />
        <Chips<PeriodId>
          items={[
            { id: 'daily', label: say('Daily', 'रोज़') },
            { id: 'weekly', label: say('Weekly', 'साप्ताहिक') },
            { id: 'monthly', label: say('Monthly', 'मासिक') },
            { id: 'custom', label: say('Custom', 'तारीखें') },
          ]}
          value={period.id}
          onChange={(id) => (id === 'custom' ? setChoosing(true) : onPeriod({ id, custom: period.custom }))}
        />
        {range && period.id === 'custom' ? <Text style={styles.dates}>{rangeLabel(range.from, range.to, locale)}</Text> : null}

        {problem && !data ? (
          <View style={styles.problem}>
            <InlineError message={problem === 'update' ? say('Insights are not available on the server yet. Your analytics page still works.', 'इनसाइट्स अभी सर्वर पर उपलब्ध नहीं हैं। एनालिटिक्स पेज पहले की तरह चलता है।') : message ?? say('Could not load insights.', 'इनसाइट्स लोड नहीं हुईं।')} />
            {problem === 'failed' ? <TextLink title={t.tryAgain} onPress={() => void state.reload()} /> : null}
          </View>
        ) : null}
        {!data && !problem ? <Skeleton style={styles.chartSkeleton} /> : null}

        {data ? (
          <View style={loading ? styles.busy : undefined}>
            <View style={[styles.trend, width < 350 && styles.trendStacked]}>
              <View style={width < 350 ? undefined : styles.trendWords}>
                <Text style={styles.label}>{say('Recorded revenue', 'दर्ज आय')}</Text>
                <Text style={styles.figure} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{data.revenue.hasRecordedPayments ? money(data.revenue.recorded.current, cur) : '—'}</Text>
                {data.revenue.hasRecordedPayments ? (
                  <>
                    <Change value={data.revenue.recorded} />
                    {data.revenue.recorded.changePercent !== null ? <Text style={styles.versus}>{versusLabel(data, say)}</Text> : null}
                  </>
                ) : null}
              </View>
              {data.revenue.hasRecordedPayments ? (
                <View style={width < 350 ? undefined : styles.flex}>
                  <TrendChart height={96} points={points} title={say('Recorded revenue over time', 'समय के साथ दर्ज आय')} format={(v) => money(v, cur)} axisFormat={(v) => compactMoney(v, cur)} />
                </View>
              ) : null}
            </View>
            {data.revenue.hasRecordedPayments ? null : (
              <Text style={styles.muted}>{say('No payments have been recorded yet. Revenue appears once you record a payment on an invoice; a finished service or a shown payment QR is not counted as received.', 'अभी कोई भुगतान दर्ज नहीं है। इनवॉइस पर भुगतान दर्ज करने पर आय यहाँ दिखेगी; पूरी हुई सर्विस या दिखाया गया पेमेंट QR प्राप्त पैसा नहीं गिना जाता।')}</Text>
            )}
            <View style={styles.tiles}>
              <StatTile small icon={width < 370 ? undefined : 'receipt'} label={say('Avg bill', 'औसत बिल')} value={data.revenue.averageBill === null ? '—' : money(data.revenue.averageBill, cur)} onPress={() => setSheet('revenue')} />
              <StatTile small icon={width < 370 ? undefined : 'returning'} label={say('Returning', 'लौटे ग्राहक')} value={data.customers.returningPercent === null ? '—' : `${Math.round(data.customers.returningPercent)}%`} onPress={() => setSheet('customers')} />
              <StatTile small icon={width < 370 ? undefined : 'group'} label={say('FastQue customers', 'FastQue ग्राहक')} value={String(data.customers.acquiredThroughFastQue)} onPress={() => setSheet('customers')} />
            </View>
          </View>
        ) : null}
      </DashCard>

      {data ? (
        <View style={[styles.wrap, loading && styles.busy]}>
          <DashCard>
            <CardTitle icon="scissors" title={say('Service activity', 'सर्विस का काम')} />
            <View style={styles.tiles}>
              <StatTile label={say('Customers served', 'सर्व किए ग्राहक')} value={String(data.customers.served.current)} onPress={() => setSheet('customers')} />
              <StatTile label={say('Services completed', 'पूरी हुई सर्विस')} value={String(data.services.completed.current)} onPress={() => setSheet('services')} />
            </View>
            <View style={styles.split}>
              <OwnerIcon name="calendar" size={22} />
              <Text style={styles.splitText}>{say('Queue', 'कतार')} <Text style={styles.strong}>{data.services.liveQueue}</Text>{'  ·  '}{say('Bookings', 'बुकिंग')} <Text style={styles.strong}>{data.services.bookings}</Text></Text>
            </View>
          </DashCard>

          <DashCard>
            <CardTitle icon="medal" title={say('Top services', 'टॉप सर्विस')} more={data.services.top.length > 3 ? { label: say('View all services', 'सभी सर्विस देखें'), onPress: () => setSheet('services') } : undefined} />
            {data.services.top.length === 0 ? <Text style={styles.muted}>{say('No completed services in this period.', 'इस अवधि में कोई पूरी सर्विस नहीं।')}</Text> : data.services.top.slice(0, 3).map((s, i) => (
              <View key={s.serviceId ?? s.name} accessible accessibilityLabel={`${i + 1}. ${s.name}: ${s.completedCount} (${Math.round(s.sharePercent)}%)`} style={[styles.serviceRow, i > 0 && styles.serviceLine]}>
                <Text style={styles.serviceName} numberOfLines={2}>{`${i + 1}.  `}<Text style={styles.name}>{s.name}</Text></Text>
                <View style={styles.bar}><View style={[styles.barFill, { width: `${(s.sharePercent / fullShare) * 100}%` }]} /></View>
                <Text style={styles.count}><Text style={styles.strong}>{s.completedCount}</Text>{` (${Math.round(s.sharePercent)}%)`}</Text>
              </View>
            ))}
          </DashCard>

          <DashCard>
            <CardTitle icon="trophy" title={say('Staff performance', 'स्टाफ़ का प्रदर्शन')} />
            {best ? (
              <View accessible accessibilityLabel={`${say('Top performer', 'टॉप परफ़ॉर्मर')}: ${best.displayName}, ${best.servicesInPeriod}`} style={styles.best}>
                <OwnerIcon name="crown" size={26} />
                <Text style={[styles.flex, styles.bestText]}><Text style={styles.bestName}>{best.displayName}</Text>{` · ${say(`${best.servicesInPeriod} ${best.servicesInPeriod === 1 ? 'service' : 'services'}`, `${best.servicesInPeriod} सर्विस`)}`}</Text>
              </View>
            ) : <Text style={styles.muted}>{say('Nobody has completed a service in this period.', 'इस अवधि में किसी ने सर्विस पूरी नहीं की।')}</Text>}
            {data.staff.length > 0 ? (
              <Pressable accessibilityRole="button" onPress={() => setSheet('staff')} style={({ pressed }) => [styles.allStaff, pressed && styles.busy]}>
                <Text style={styles.allStaffText}>{`${say('View all staff', 'सभी स्टाफ़ देखें')} (${team})`}</Text>
                <OwnerIcon name="next" size={18} color={fastQue.pink} />
              </Pressable>
            ) : null}
          </DashCard>

          <DashCard>
            <CardTitle icon="bulb" title={say('Smart insight', 'स्मार्ट सुझाव')} more={suggestions.length > 1 ? { label: `${say('All suggestions', 'सभी सुझाव')} (${suggestions.length})`, text: say(`All ${suggestions.length}`, `सभी ${suggestions.length}`), onPress: () => setSheet('tips') } : undefined} />
            {tip ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`${tip.title}. ${tip.reason} ${tip.button}`} onPress={() => go.suggestion(tip.action)} style={({ pressed }) => [styles.smart, pressed && styles.busy]}>
                <OwnerIcon name={TIP_ICONS[tip.action] ?? 'chart'} size={28} />
                <Text style={[styles.flex, styles.tipText]}>{tip.title}{'\n'}<Text style={styles.tipReason}>{tip.reason}</Text></Text>
                <OwnerIcon name="next" size={18} />
              </Pressable>
            ) : <Text style={styles.muted}>{say('Nothing in this period needs action. Suggestions appear when your numbers show something to act on.', 'इस अवधि में कुछ करने की ज़रूरत नहीं। आपके आँकड़ों में कुछ दिखने पर सुझाव यहाँ आएँगे।')}</Text>}
          </DashCard>

          <DashCard style={styles.linkCard}><LinkRow last icon="missed" title={say('Cancellation trends', 'रद्द होने का रुझान')} onPress={() => setSheet('cancellations')} /></DashCard>
          <DashCard style={styles.linkCard}><LinkRow last icon="clock" title={say('Busiest hours', 'सबसे व्यस्त घंटे')} value={peak ? hourSpan(peak.hour) : '—'} onPress={() => setSheet('hours')} /></DashCard>
          {overview && overview.branches.length > 1 ? <DashCard style={styles.linkCard}><LinkRow last icon="shop" title={say('Your branches', 'आपकी शाखाएँ')} value={String(overview.branches.length)} onPress={() => setSheet('branches')} /></DashCard> : null}
        </View>
      ) : null}

      <Pressable accessibilityRole="button" accessibilityLabel={analyticsTitle} onPress={go.analytics} style={({ pressed }) => pressed && styles.busy}>
        <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={styles.fullEdge}>
          <View style={styles.full}>
            <BrandIcon name="chart" size={32} />
            <View style={styles.flex}>
              {/* Coloured word by word: letters must stay joined in Hindi, and gradient text needs a native library. */}
              <Text style={styles.fullTitle}>
                {analyticsTitle.split(' ').map((word, i, all) => <Text key={i} style={{ color: mixColor(fastQue.pink, resolved === 'light' ? '#c2410c' : fastQue.gradientEnd, all.length > 1 ? i / (all.length - 1) : 0) }}>{`${i > 0 ? ' ' : ''}${word}`}</Text>)}
              </Text>
              <Text style={styles.fullNote}>{say('Revenue reports, sources, reviews, offers', 'आय रिपोर्ट, बुकिंग स्रोत, समीक्षाएँ, ऑफ़र')}</Text>
            </View>
            <OwnerIcon name="open" size={24} />
          </View>
        </GradientView>
      </Pressable>

      {sheet && data ? <InsightSheet id={sheet} data={data} overview={overview} suggestions={suggestions} go={go} onClose={() => setSheet(null)} /> : null}
      {choosing && timeZone ? <RangeSheet today={todayInZone(timeZone)} initial={period.custom} onClose={() => setChoosing(false)} onChoose={(custom) => { setChoosing(false); onPeriod({ id: 'custom', custom }); }} /> : null}
    </View>
  );
}

const makeStyles = (tokens: ThemeTokens) => {
  const { fastQue } = tokens;
  const light = tokens.resolved === 'light';
  const line = light ? fastQue.border : 'rgba(255,255,255,0.20)';
  return StyleSheet.create({
    wrap: { gap: space[3] },
    flex: { flex: 1, minWidth: 0 },
    busy: { opacity: 0.5 },
    problem: { marginTop: space[3] },
    chartSkeleton: { height: 180, borderRadius: 14, marginTop: space[3] },
    dates: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 19, color: fastQue.textMuted, marginTop: 6 },
    trend: { flexDirection: 'row', gap: 10, marginTop: 8 },
    trendStacked: { flexDirection: 'column', gap: 0 },
    trendWords: { width: '38%', paddingTop: 6 },
    label: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.text },
    figure: { fontFamily: font.bodyBold, fontSize: 27, lineHeight: 37, color: fastQue.text },
    versus: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18, color: fastQue.textSecondary },
    muted: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 19, color: fastQue.textMuted },
    strong: { fontFamily: font.bodyBold, color: fastQue.text },
    tiles: { flexDirection: 'row', gap: space[2], marginTop: 4 },
    split: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 8 },
    splitText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
    serviceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 34, paddingVertical: 4 },
    serviceLine: { borderTopWidth: 1, borderTopColor: line },
    serviceName: { width: '36%', fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.text },
    name: { fontFamily: font.bodySemiBold },
    count: { minWidth: 68, textAlign: 'right', fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.text },
    bar: { flex: 1, height: 11, borderRadius: 6, backgroundColor: light ? fastQue.border : '#474347', overflow: 'hidden' },
    barFill: { height: '100%', borderRadius: 6, backgroundColor: fastQue.pink },
    best: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, borderRadius: 12, borderWidth: 1, paddingVertical: 6, paddingHorizontal: 14, borderColor: light ? 'rgba(46,125,50,0.5)' : 'rgba(92,236,106,0.55)', backgroundColor: light ? '#eef8ef' : '#0b1f12' },
    bestText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
    bestName: { fontFamily: font.bodyBold, color: goodFor(tokens) },
    allStaff: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40, paddingHorizontal: 6, marginTop: 4 },
    allStaffText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.pink },
    smart: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderRadius: 12, borderWidth: 1, paddingVertical: 8, paddingHorizontal: 12, borderColor: light ? 'rgba(179,107,0,0.5)' : 'rgba(251,190,80,0.65)', backgroundColor: light ? '#fff7e8' : '#2b1b0e' },
    tipText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
    tipReason: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18 },
    linkCard: { paddingVertical: 2 },
    fullEdge: { borderRadius: 16, padding: 1.5 },
    full: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 14.5, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: light ? fastQue.card : '#100e12' },
    fullTitle: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base) },
    fullNote: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18, color: fastQue.text },
  });
};
