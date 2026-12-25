import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { OwnerOverviewDto } from '@barbercue/shared';
import { useLanguage } from '../../../lib/language-context';
import {
  compactMoney, elapsedSeries, hourSpan, money, periodRange, pointLabel, rangeLabel, suggestionText, topPerformer, versusLabel,
  type PeriodId, type Suggestion,
} from '../../../lib/owner-dashboard';
import { todayInZone } from '../../../lib/revenue-report';
import { font, fontSize, lineHeightFor, space } from '../../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { InlineError, PremiumButton, Skeleton } from '../../ui';
import type { InsightsState } from './data';
import { InsightSheet, type InsightSheetId } from './InsightSheet';
import { CardTitle, Change, Chips, DashCard, LinkRow, OwnerIcon, StatTile, TextLink, useSay } from './parts';
import { RangeSheet } from './RangeSheet';
import type { DashboardTargets } from './targets';
import { TrendChart } from './TrendChart';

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
  const { fastQue } = useThemeTokens();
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
  const topMax = data?.services.top[0]?.completedCount ?? 1;

  return (
    <View style={styles.wrap}>
      <DashCard>
        <CardTitle icon="chart" title={say('Business performance', 'बिज़नेस का प्रदर्शन')} />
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
        {range ? <Text style={styles.dates}>{`${period.id === 'daily' ? say('Today', 'आज') : period.id === 'weekly' ? say('Last 7 days', 'पिछले 7 दिन') : period.id === 'monthly' ? say('Last 30 days', 'पिछले 30 दिन') : say('Chosen dates', 'चुनी हुई तारीखें')} · ${rangeLabel(range.from, range.to, locale)}`}</Text> : null}

        {problem && !data ? (
          <View style={styles.problem}>
            <InlineError message={problem === 'update' ? say('Insights are not available on the server yet. Your analytics page still works.', 'इनसाइट्स अभी सर्वर पर उपलब्ध नहीं हैं। एनालिटिक्स पेज पहले की तरह चलता है।') : message ?? say('Could not load insights.', 'इनसाइट्स लोड नहीं हुईं।')} />
            {problem === 'failed' ? <TextLink title={t.tryAgain} onPress={() => void state.reload()} /> : null}
          </View>
        ) : null}
        {!data && !problem ? <Skeleton style={styles.chartSkeleton} /> : null}

        {data ? (
          <View style={loading ? styles.busy : undefined}>
            <Text style={styles.label}>{say('Recorded revenue', 'दर्ज आय')}</Text>
            <View style={styles.figureRow}>
              <Text style={styles.figure} numberOfLines={1} adjustsFontSizeToFit>{data.revenue.hasRecordedPayments ? money(data.revenue.recorded.current, cur) : '—'}</Text>
              {data.revenue.hasRecordedPayments ? (
                <View style={styles.versus}>
                  <Change value={data.revenue.recorded} />
                  {data.revenue.recorded.changePercent !== null ? <Text style={styles.muted}>{versusLabel(data, locale, say)}</Text> : null}
                </View>
              ) : null}
            </View>
            {data.revenue.hasRecordedPayments ? (
              <TrendChart points={points} title={say('Recorded revenue over time', 'समय के साथ दर्ज आय')} format={(v) => money(v, cur)} axisFormat={(v) => compactMoney(v, cur)} />
            ) : (
              <Text style={styles.muted}>{say('No payments have been recorded yet. Revenue appears once you record a payment on an invoice; a finished service or a shown payment QR is not counted as received.', 'अभी कोई भुगतान दर्ज नहीं है। इनवॉइस पर भुगतान दर्ज करने पर आय यहाँ दिखेगी; पूरी हुई सर्विस या दिखाया गया पेमेंट QR प्राप्त पैसा नहीं गिना जाता।')}</Text>
            )}
            <View style={styles.tiles}>
              <StatTile small label={say('Avg bill', 'औसत बिल')} value={data.revenue.averageBill === null ? '—' : money(data.revenue.averageBill, cur)} onPress={() => setSheet('revenue')} />
              <StatTile small label={say('Returning', 'लौटे ग्राहक')} value={data.customers.returningPercent === null ? '—' : `${Math.round(data.customers.returningPercent)}%`} onPress={() => setSheet('customers')} />
              <StatTile small label={say('New via FastQue', 'FastQue से नए')} value={String(data.customers.acquiredThroughFastQue)} onPress={() => setSheet('customers')} />
            </View>
            <TextLink title={say('Payments, bills and estimates', 'भुगतान, बिल और अनुमान')} onPress={() => setSheet('revenue')} />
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
            <Text style={styles.split}>{`${say('Live Queue', 'लाइव कतार')} ${data.services.liveQueue}  ·  ${say('Bookings', 'बुकिंग')} ${data.services.bookings}`}</Text>
          </DashCard>

          <DashCard>
            <CardTitle icon="star" title={say('Top services', 'टॉप सर्विस')} />
            {data.services.top.length === 0 ? <Text style={styles.muted}>{say('No completed services in this period.', 'इस अवधि में कोई पूरी सर्विस नहीं।')}</Text> : data.services.top.slice(0, 3).map((s, i) => (
              <View key={s.serviceId ?? s.name} style={styles.serviceRow}>
                <Text style={styles.rank}>{i + 1}</Text>
                <View style={styles.flex}>
                  <View style={styles.serviceHead}>
                    <Text style={styles.name} numberOfLines={1}>{s.name}</Text>
                    <Text style={styles.count}>{`${s.completedCount} (${Math.round(s.sharePercent)}%)`}</Text>
                  </View>
                  <View style={styles.bar}><View style={[styles.barFill, { width: `${(s.completedCount / Math.max(1, topMax)) * 100}%` }]} /></View>
                </View>
              </View>
            ))}
            {data.services.top.length > 3 ? <TextLink title={say('View all services', 'सभी सर्विस देखें')} onPress={() => setSheet('services')} /> : null}
          </DashCard>

          <DashCard>
            <CardTitle icon="staff" title={say('Staff performance', 'स्टाफ़ का प्रदर्शन')} />
            {best ? (
              <View style={styles.best}>
                <OwnerIcon name="crown" size={26} />
                <View style={styles.flex}>
                  <Text style={styles.muted}>{say('Top performer', 'टॉप परफ़ॉर्मर')}</Text>
                  <Text style={styles.bestName} numberOfLines={1}>{best.displayName}</Text>
                  <Text style={styles.muted}>{say(`${best.servicesInPeriod} services · ${money(best.recordedRevenue, cur)} recorded`, `${best.servicesInPeriod} सर्विस · ${money(best.recordedRevenue, cur)} दर्ज`)}</Text>
                </View>
              </View>
            ) : <Text style={styles.muted}>{say('Nobody has completed a service in this period.', 'इस अवधि में किसी ने सर्विस पूरी नहीं की।')}</Text>}
            {data.staff.length > 0 ? <TextLink title={`${say('View all staff', 'सभी स्टाफ़ देखें')} (${team})`} onPress={() => setSheet('staff')} /> : null}
          </DashCard>

          <DashCard style={styles.smart}>
            <CardTitle icon="bulb" title={say('Smart insight', 'स्मार्ट सुझाव')} />
            {suggestions[0] ? (
              <>
                <Text style={styles.name}>{suggestions[0].title}</Text>
                <Text style={styles.reason}>{suggestions[0].reason}</Text>
                <PremiumButton title={suggestions[0].button} variant="secondary" onPress={() => go.suggestion(suggestions[0].action)} style={styles.smartButton} />
                {suggestions.length > 1 ? <TextLink title={`${say('All suggestions', 'सभी सुझाव')} (${suggestions.length})`} onPress={() => setSheet('tips')} /> : null}
              </>
            ) : <Text style={styles.reason}>{say('Nothing in this period needs action. Suggestions appear when your numbers show something to act on.', 'इस अवधि में कुछ करने की ज़रूरत नहीं। आपके आँकड़ों में कुछ दिखने पर सुझाव यहाँ आएँगे।')}</Text>}
            <Text style={styles.source}>{say("Worked out from your shop's own numbers.", 'आपकी दुकान के अपने आँकड़ों से निकाला गया।')}</Text>
          </DashCard>

          <DashCard style={styles.links}>
            <LinkRow icon="cancel" iconColor={fastQue.error} title={say('Cancellations and no-shows', 'रद्द और नो-शो')} value={String(data.cancellations.cancelled.current + data.cancellations.noShow.current)} onPress={() => setSheet('cancellations')} />
            <LinkRow last={!overview || overview.branches.length < 2} icon="clock" title={say('Busiest hours', 'सबसे व्यस्त घंटे')} value={peak ? hourSpan(peak.hour) : '—'} onPress={() => setSheet('hours')} />
            {overview && overview.branches.length > 1 ? <LinkRow last icon="shop" title={say('Your branches', 'आपकी शाखाएँ')} value={String(overview.branches.length)} onPress={() => setSheet('branches')} /> : null}
          </DashCard>
        </View>
      ) : null}

      <DashCard label={say('Full business analytics', 'पूरा बिज़नेस एनालिटिक्स')} onPress={go.analytics} style={styles.full}>
        <OwnerIcon name="chart" size={24} />
        <View style={styles.flex}>
          <Text style={styles.name}>{say('Full business analytics', 'पूरा बिज़नेस एनालिटिक्स')}</Text>
          <Text style={styles.muted}>{say('Revenue reports, sources, reviews, offers and more', 'आय रिपोर्ट, बुकिंग स्रोत, समीक्षाएँ, ऑफ़र और बहुत कुछ')}</Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </DashCard>

      {sheet && data ? <InsightSheet id={sheet} data={data} overview={overview} suggestions={suggestions} go={go} onClose={() => setSheet(null)} /> : null}
      {choosing && timeZone ? <RangeSheet today={todayInZone(timeZone)} initial={period.custom} onClose={() => setChoosing(false)} onChoose={(custom) => { setChoosing(false); onPeriod({ id: 'custom', custom }); }} /> : null}
    </View>
  );
}

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => StyleSheet.create({
  wrap: { gap: space[3] },
  flex: { flex: 1, minWidth: 0 },
  busy: { opacity: 0.5 },
  problem: { marginTop: space[3] },
  chartSkeleton: { height: 260, borderRadius: 14, marginTop: space[3] },
  dates: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 19, color: fastQue.textMuted, marginTop: space[2] },
  label: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary, marginTop: space[2] },
  figureRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space[3] },
  figure: { fontFamily: font.bodyBold, fontSize: 28, lineHeight: 38, color: fastQue.text, flexShrink: 1 },
  versus: { flexShrink: 1 },
  muted: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 19, color: fastQue.textMuted },
  tiles: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  split: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary, textAlign: 'center', marginTop: 10 },
  serviceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  serviceHead: { flexDirection: 'row', gap: space[2], justifyContent: 'space-between' },
  rank: { width: 18, textAlign: 'center', fontFamily: font.bodyBold, fontSize: fontSize.sm, color: fastQue.textMuted },
  name: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  count: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  bar: { height: 6, borderRadius: 3, backgroundColor: fastQue.border, marginTop: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3, backgroundColor: fastQue.pink },
  best: { flexDirection: 'row', alignItems: 'center', gap: space[3], borderRadius: 14, borderWidth: 1, padding: space[3], borderColor: resolved === 'light' ? 'rgba(46,125,50,0.4)' : 'rgba(114,213,154,0.4)', backgroundColor: resolved === 'light' ? '#eef8ef' : '#101d15' },
  bestName: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  smart: { borderColor: resolved === 'light' ? 'rgba(179,107,0,0.45)' : 'rgba(255,195,104,0.45)', backgroundColor: resolved === 'light' ? '#fff7e8' : '#1f180d' },
  smartButton: { marginTop: space[3] },
  reason: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  source: { fontFamily: font.bodyRegular, fontSize: 11, lineHeight: 17, color: fastQue.textMuted, marginTop: space[2] },
  links: { paddingVertical: 4 },
  full: { flexDirection: 'row', alignItems: 'center', gap: space[3], borderColor: fastQue.pink },
  chevron: { fontFamily: font.bodyMedium, fontSize: 24, lineHeight: 28, color: fastQue.textMuted },
});
