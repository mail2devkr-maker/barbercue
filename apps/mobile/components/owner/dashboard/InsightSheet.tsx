import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { OwnerInsightsDto, OwnerOverviewDto, PeriodComparisonDto } from '@barbercue/shared';
import { elapsedSeries, hourSpan, money, pointLabel, rangeLabel, topPerformer, weekdayName, type Suggestion } from '../../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, space } from '../../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { PremiumButton, SafeImage } from '../../ui';
import { CardTitle, Change, DashCard, DetailSheet, OwnerIcon, TextLink, useSay } from './parts';
import type { DashboardTargets } from './targets';
import { TrendChart } from './TrendChart';

export type InsightSheetId = 'revenue' | 'customers' | 'services' | 'staff' | 'cancellations' | 'hours' | 'tips' | 'branches';

/** The pages behind the Insights cards: every number in full, then the way on to the full report. */
export function InsightSheet({ id, data, overview, suggestions, go, onClose }: {
  id: InsightSheetId;
  data: OwnerInsightsDto;
  overview: OwnerOverviewDto | null;
  suggestions: Suggestion[];
  go: DashboardTargets;
  onClose: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { say, locale } = useSay();
  const cur = data.currency;
  const leave = (open: () => void) => () => { onClose(); open(); };
  const dates = rangeLabel(data.from, data.to, locale);

  const line = (label: string, value: string | number, extra?: { note?: string; change?: PeriodComparisonDto; goodWhen?: 'up' | 'down' }) => (
    <View key={label} style={styles.line}>
      <View style={styles.flex}>
        <Text style={styles.lineLabel}>{label}</Text>
        {extra?.note ? <Text style={styles.muted}>{extra.note}</Text> : null}
      </View>
      <View style={styles.lineEnd}>
        <Text style={styles.lineValue}>{value}</Text>
        {extra?.change ? <Change value={extra.change} goodWhen={extra.goodWhen} /> : null}
      </View>
    </View>
  );
  const bars = (rows: { key: string; label: string; value: number }[]) => {
    const max = Math.max(1, ...rows.map((r) => r.value));
    return rows.map((r) => (
      <View key={r.key} accessible accessibilityLabel={`${r.label}: ${r.value}`} style={styles.barRow}>
        <Text style={styles.barLabel}>{r.label}</Text>
        <View style={styles.bar}><View style={[styles.barFill, { width: `${(r.value / max) * 100}%` }]} /></View>
        <Text style={styles.barValue}>{r.value}</Text>
      </View>
    ));
  };

  let title = '';
  let body: ReactNode = null;
  switch (id) {
    case 'revenue':
      title = say('Payments, bills and estimates', 'भुगतान, बिल और अनुमान');
      body = (
        <>
          <DashCard>
            <CardTitle icon="rupee" title={say('Recorded payments', 'दर्ज भुगतान')} />
            <Text style={styles.muted}>{say('Money your shop recorded as received, after refunds.', 'दुकान ने जो पैसा मिलना दर्ज किया, रिफ़ंड घटाकर।')}</Text>
            {line(dates, money(data.revenue.recorded.current, cur), { change: data.revenue.recorded, note: data.revenue.recorded.changePercent === null ? undefined : `${say('vs', 'तुलना:')} ${rangeLabel(data.previousFrom, data.previousTo, locale)}` })}
            {overview ? line(say('This week', 'इस हफ़्ते'), money(overview.revenue.thisWeek.current, cur), { change: overview.revenue.thisWeek, note: say('vs same days last week', 'पिछले हफ़्ते के इन्हीं दिनों से') }) : null}
            {overview ? line(say('This month', 'इस महीने'), money(overview.revenue.thisMonth.current, cur), { change: overview.revenue.thisMonth, note: say('vs same days last month', 'पिछले महीने के इन्हीं दिनों से') }) : null}
          </DashCard>
          <DashCard>
            <CardTitle icon="booking" title={say('Bills', 'बिल')} />
            {line(say('Average bill', 'औसत बिल'), data.revenue.averageBill === null ? '—' : money(data.revenue.averageBill, cur), { note: say(`${data.revenue.billCount} bills in this period`, `इस अवधि में ${data.revenue.billCount} बिल`) })}
            {line(say('Billed in this period', 'इस अवधि में बिल की रकम'), money(data.revenue.invoicedAmount, cur), { note: say('May not be paid yet', 'हो सकता है अभी भुगतान न हुआ हो') })}
            {line(say('Still to be paid', 'अभी बाकी'), money(data.revenue.outstandingAmount, cur), { note: say(`${data.revenue.outstandingCount} unpaid invoices, of any date`, `${data.revenue.outstandingCount} इनवॉइस बाकी, किसी भी तारीख की`) })}
          </DashCard>
          <DashCard>
            <CardTitle icon="scissors" title={say('Estimate', 'अनुमान')} />
            {line(say('Value of finished services', 'पूरी हुई सर्विस की कीमत'), `≈ ${money(data.revenue.estimatedServiceValue, cur)}`, { note: say('At listed prices. An estimate, not revenue.', 'सूची-कीमत पर। अनुमान है, आय नहीं।') })}
          </DashCard>
          <TextLink title={say('Open invoices', 'इनवॉइस खोलें')} onPress={leave(() => go.business('invoices'))} />
          <TextLink title={say('Open revenue report', 'आय रिपोर्ट खोलें')} onPress={leave(() => go.business('report'))} />
        </>
      );
      break;
    case 'customers':
      title = say('Customers', 'ग्राहक');
      body = (
        <DashCard>
          {line(say('Customers served', 'सर्व किए ग्राहक'), data.customers.served.current, { note: say('Finished visits. One visit counts once, whatever the number of services.', 'पूरी हुई विज़िट। एक विज़िट एक बार गिनी जाती है, सर्विस कितनी भी हों।'), change: data.customers.served })}
          {line(say('New customers', 'नए ग्राहक'), data.customers.newCustomers, { note: say('First visit ever to your shop', 'आपकी दुकान पर पहली विज़िट') })}
          {line(say('Returning customers', 'लौटे ग्राहक'), data.customers.returningCustomers, { note: data.customers.returningPercent === null ? undefined : say(`${data.customers.returningPercent}% of FastQue customers`, `FastQue ग्राहकों का ${data.customers.returningPercent}%`) })}
          {line(say('New through FastQue', 'FastQue से आए नए ग्राहक'), data.customers.acquiredThroughFastQue, { note: say('New customers who booked or joined the queue in FastQue themselves', 'नए ग्राहक जिन्होंने FastQue पर खुद बुकिंग की या कतार में जुड़े') })}
          {line(say('Visits without an account', 'बिना खाते की विज़िट'), data.customers.guestVisits, { note: say('Added at the shop, so they cannot be called new or returning', 'दुकान पर जोड़े गए, इसलिए नए या पुराने नहीं कहे जा सकते') })}
        </DashCard>
      );
      break;
    case 'services':
      title = say('Services completed', 'पूरी हुई सर्विस');
      body = (
        <>
          <DashCard>
            {line(say('All services', 'कुल सर्विस'), data.services.completed.current, { change: data.services.completed })}
            {line(say('From Live Queue', 'लाइव कतार से'), data.services.liveQueue)}
            {line(say('From bookings', 'बुकिंग से'), data.services.bookings)}
          </DashCard>
          <DashCard>
            <CardTitle icon="medal" title={say('Most popular first', 'सबसे लोकप्रिय पहले')} />
            {data.services.top.length === 0 ? <Text style={styles.muted}>{say('No completed services in this period.', 'इस अवधि में कोई पूरी सर्विस नहीं।')}</Text> : data.services.top.map((s) => line(s.name, s.completedCount, { note: `${s.sharePercent}%` }))}
          </DashCard>
        </>
      );
      break;
    case 'staff': {
      title = say('Staff performance', 'स्टाफ़ का प्रदर्शन');
      const best = topPerformer(data.staff);
      body = (
        <>
          {data.staff.map((s) => (
            <DashCard key={s.staffId ?? 'none'} style={best && s.staffId === best.staffId ? styles.best : undefined}>
              <View style={styles.person}>
                {s.photoUrl ? <SafeImage url={s.photoUrl} alt={s.displayName ?? ''} style={styles.photo} /> : <View style={[styles.photo, styles.noPhoto]}><OwnerIcon name="person" size={22} /></View>}
                <View style={styles.flex}>
                  <Text style={styles.personName}>{s.staffId === null ? say('Not linked to a staff member', 'किसी स्टाफ़ से जुड़ा नहीं') : s.displayName}</Text>
                  {best && s.staffId === best.staffId ? <Text style={styles.bestText}>{say('Top performer', 'टॉप परफ़ॉर्मर')}</Text> : null}
                  {!s.current && s.staffId !== null ? <Text style={styles.muted}>{say('No longer at the shop', 'अब दुकान पर नहीं')}</Text> : null}
                </View>
                {best && s.staffId === best.staffId ? <OwnerIcon name="crown" size={24} /> : null}
              </View>
              {line(say('Recorded revenue', 'दर्ज आय'), money(s.recordedRevenue, cur), { note: say('From bills of visits they completed', 'उनकी पूरी की हुई विज़िट के बिल से') })}
              {line(say('Services today', 'आज की सर्विस'), s.servicesToday)}
              {line(say('Services in this period', 'इस अवधि की सर्विस'), s.servicesInPeriod, { note: say(`${s.customersInPeriod} customers`, `${s.customersInPeriod} ग्राहक`) })}
              {line(say('Services since joining', 'अब तक की कुल सर्विस'), s.servicesAllTime)}
            </DashCard>
          ))}
          <TextLink title={say('Open staff page', 'स्टाफ़ पेज खोलें')} onPress={leave(() => go.business('team'))} />
        </>
      );
      break;
    }
    case 'cancellations': {
      title = say('Cancellations and no-shows', 'रद्द और नो-शो');
      const c = data.cancellations;
      const points = elapsedSeries(data).map((p) => ({ key: p.key, label: pointLabel(p.key, data.unit, locale), value: p.cancelled + p.noShow }));
      const actors: [string, number][] = [
        [say('Cancelled by customers', 'ग्राहकों ने रद्द की'), c.byActor.CUSTOMER ?? 0],
        [say('Cancelled by the shop', 'दुकान ने रद्द की'), (c.byActor.OWNER ?? 0) + (c.byActor.STAFF ?? 0)],
      ];
      const rest = Object.values(c.byActor).reduce((sum, n) => sum + n, 0) - actors.reduce((sum, [, n]) => sum + n, 0);
      body = (
        <>
          <DashCard>
            <CardTitle icon="cancel" title={say('Bookings', 'बुकिंग')} />
            <TrendChart points={points} title={say('Cancelled and no-show bookings over time', 'समय के साथ रद्द और नो-शो बुकिंग')} format={(v) => String(v)} axisFormat={(v) => String(Math.round(v * 10) / 10)} />
            {line(say('Cancelled', 'रद्द'), c.cancelled.current, { change: c.cancelled, goodWhen: 'down', note: c.cancellationRatePercent === null ? undefined : say(`${c.cancellationRatePercent}% of bookings`, `बुकिंग का ${c.cancellationRatePercent}%`) })}
            {line(say('No-shows', 'नो-शो'), c.noShow.current, { change: c.noShow, goodWhen: 'down', note: c.noShowRatePercent === null ? undefined : say(`${c.noShowRatePercent}% of appointments`, `अपॉइंटमेंट का ${c.noShowRatePercent}%`) })}
            {c.cancelled.current > 0 ? actors.map(([label, n]) => line(label, n)) : null}
            {rest > 0 ? line(say('Other or not recorded', 'अन्य या दर्ज नहीं'), rest) : null}
          </DashCard>
          <DashCard>
            <CardTitle icon="live" title={say('Live Queue (counted separately)', 'लाइव कतार (अलग गिनती)')} />
            {line(say('Cancelled', 'रद्द'), c.liveQueue.cancelled)}
            {line(say('Expired', 'समय बीता'), c.liveQueue.expired)}
            {line(say('No-shows', 'नो-शो'), c.liveQueue.noShow)}
            {overview ? <Text style={styles.muted}>{say(`Today: ${overview.queueSummary.completedToday} completed, ${overview.queueSummary.cancelledToday + overview.queueSummary.expiredToday} cancelled or expired, ${overview.queueSummary.noShowToday} no-show.`, `आज: ${overview.queueSummary.completedToday} पूरी, ${overview.queueSummary.cancelledToday + overview.queueSummary.expiredToday} रद्द या समय बीता, ${overview.queueSummary.noShowToday} नो-शो।`)}</Text> : null}
          </DashCard>
          <TextLink title={say('See reasons and charges', 'कारण और चार्ज देखें')} onPress={leave(() => go.business('cancellations'))} />
        </>
      );
      break;
    }
    case 'hours':
      title = say('Busiest hours', 'सबसे व्यस्त घंटे');
      body = data.byHour.length === 0 ? <Text style={styles.muted}>{say('No finished visits in this period.', 'इस अवधि में कोई पूरी विज़िट नहीं।')}</Text> : (
        <>
          <DashCard>
            <CardTitle icon="clock" title={say('Visits by hour', 'घंटे के अनुसार विज़िट')} />
            <Text style={styles.muted}>{say('By the booked time, or when the customer joined the queue.', 'बुकिंग के समय से, या ग्राहक कतार में कब जुड़ा।')}</Text>
            {bars(data.byHour.map((h) => ({ key: String(h.hour), label: hourSpan(h.hour), value: h.visits })))}
          </DashCard>
          <DashCard>
            <CardTitle icon="calendar" title={say('Visits by day', 'दिन के अनुसार विज़िट')} />
            {bars(data.byWeekday.map((d) => ({ key: String(d.dayOfWeek), label: weekdayName(d.dayOfWeek, say), value: d.visits })))}
          </DashCard>
          <TextLink title={say('Open staff schedule', 'टीम का शेड्यूल खोलें')} onPress={leave(() => go.business('schedule'))} />
        </>
      );
      break;
    case 'tips':
      title = say('All suggestions', 'सभी सुझाव');
      body = (
        <>
          {suggestions.map((s) => (
            <DashCard key={s.code}>
              <Text style={styles.personName}>{s.title}</Text>
              <Text style={styles.lineLabel}>{s.reason}</Text>
              <PremiumButton title={s.button} variant="secondary" onPress={leave(() => go.suggestion(s.action))} style={styles.button} />
            </DashCard>
          ))}
          <Text style={styles.muted}>{say("Worked out from your shop's own numbers for the dates you chose. No outside service sees them.", 'चुनी हुई तारीखों के आपकी दुकान के अपने आँकड़ों से निकाला गया। कोई बाहरी सेवा इन्हें नहीं देखती।')}</Text>
        </>
      );
      break;
    case 'branches':
      title = say('Your branches', 'आपकी शाखाएँ');
      body = (
        <DashCard>
          <Text style={styles.muted}>{say('Recorded revenue today, only shops you own.', 'आज की दर्ज आय, सिर्फ़ आपकी दुकानें।')}</Text>
          {(overview?.branches ?? []).map((b) => <View key={b.salonId}>{line(b.name, money(b.recordedRevenueToday, b.currency ?? cur), { note: say(`${b.waiting} waiting · ${b.inService} in service`, `${b.waiting} इंतज़ार में · ${b.inService} सर्विस में`) })}</View>)}
        </DashCard>
      );
      break;
  }

  return (
    <DetailSheet visible title={title} onClose={onClose}>
      {id === 'branches' ? null : <Text style={styles.dates}>{dates}</Text>}
      {body}
    </DetailSheet>
  );
}

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dates: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  muted: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 19, color: fastQue.textMuted },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: 8, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fastQue.border },
  lineLabel: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  lineEnd: { alignItems: 'flex-end', maxWidth: '45%' },
  lineValue: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 30 },
  barLabel: { width: 92, fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 19, color: fastQue.textSecondary },
  bar: { flex: 1, height: 10 },
  barFill: { height: '100%', minWidth: 3, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: fastQue.pink },
  barValue: { minWidth: 26, textAlign: 'right', fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.text },
  person: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginBottom: 4 },
  photo: { width: 44, height: 44, borderRadius: 22 },
  noPhoto: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.backgroundRaised },
  personName: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  best: { borderColor: resolved === 'light' ? 'rgba(46,125,50,0.5)' : 'rgba(114,213,154,0.5)' },
  bestText: { fontFamily: font.bodySemiBold, fontSize: 12, lineHeight: 19, color: fastQue.success },
  button: { marginTop: space[3] },
});
