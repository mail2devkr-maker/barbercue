import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../../lib/language-context';
import type { LocationNudge } from '../../../lib/location-proposal';
import { attentionItems, capacityTone, chairSplit, clockTime, liveCounts, money, staffSplit, targetProgress, type Split } from '../../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, space } from '../../../lib/theme';
import { ON_ACCENT, useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { GradientView, InlineError, Skeleton } from '../../ui';
import type { OverviewState } from './data';
import { CardTitle, DashCard, LinkRow, OwnerIcon, SplitBar, StatTile, TextLink, toneColor, useSay } from './parts';
import type { DashboardTargets } from './targets';
import { TargetSheet } from './TargetSheet';
import { WalkInSheet } from './WalkInSheet';

export function OverviewTab({ salonId, owner, state, go }: { salonId: string; owner: boolean; state: OverviewState; go: DashboardTargets }) {
  const styles = useThemedStyles(makeStyles);
  const tokens = useThemeTokens();
  const { t } = useLanguage();
  const { say, locale } = useSay();
  const [sheet, setSheet] = useState<'walkin' | 'target' | null>(null);
  const { overview, capacity, location, overviewError, capacityFailed, loading } = state;
  const then = (open: () => void) => () => { setSheet(null); open(); };

  const live = liveCounts(overview, capacity);
  const chairs = chairSplit(capacity);
  const staff = staffSplit(capacity);
  const today = overview?.bookingsToday;
  const next = overview?.nextAppointment;
  const alerts = owner ? attentionItems(overview, location) : [];
  const wait = capacity?.averageEstimatedWaitMinutes ?? null;

  return (
    <View style={styles.wrap}>
      {owner && overviewError ? (
        <View>
          <InlineError message={overview ? `${overviewError} ${say('Showing the last loaded numbers.', 'पिछले लोड किए नंबर दिख रहे हैं।')}` : overviewError} />
          <TextLink title={t.tryAgain} onPress={() => void state.reload()} />
        </View>
      ) : null}

      {owner ? <RevenueCard state={state} onEditTarget={() => setSheet('target')} onOpen={() => go.business('payments')} /> : (
        <Text style={styles.muted}>{say('Money and booking totals of this shop are shown only to its owner.', 'इस दुकान की आय और बुकिंग के आँकड़े सिर्फ़ इसके मालिक को दिखते हैं।')}</Text>
      )}

      {alerts.length > 0 ? (
        <DashCard style={styles.attention}>
          <CardTitle icon="alert" title={say('Needs attention', 'ध्यान दें')} />
          {alerts.map((id, i) => {
            const last = i === alerts.length - 1;
            if (id === 'unpaid' && overview) {
              const count = overview.revenue.unpaidInvoiceCount;
              return <LinkRow key={id} icon="rupee" iconColor={tokens.fastQue.error} last={last} onPress={() => go.business('invoices')} title={`${money(overview.revenue.unpaidInvoiceTotal, overview.currency)} ${say('payment due', 'भुगतान बाकी')}`} note={`${count} ${say(count === 1 ? 'unpaid invoice' : 'unpaid invoices', 'इनवॉइस बाकी')}`} />;
            }
            if (id === 'location' && location) return <LinkRow key={id} icon="pin" iconColor={tokens.fastQue.warning} last={last} onPress={go.shopLocation} {...locationWords(location, say)} />;
            const count = overview?.lowStockCount ?? 0;
            return <LinkRow key={id} icon="box" iconColor={tokens.fastQue.warning} last={last} onPress={go.lowStock} title={say('Low stock', 'स्टॉक कम है')} note={`${count} ${say(count === 1 ? 'product to refill' : 'products to refill', 'उत्पाद भरने हैं')}`} />;
          })}
        </DashCard>
      ) : null}

      <View style={styles.pair}>
        {([['walkin', say('Add walk-in', 'वॉक-इन जोड़ें'), () => setSheet('walkin')], ['booking', say('New booking', 'नई बुकिंग'), go.newBooking]] as const).map(([icon, title, open]) => (
          <DashCard key={icon} label={title} onPress={open} style={styles.quick}>
            <OwnerIcon name={icon} size={24} />
            <Text style={styles.quickText}>{title}</Text>
          </DashCard>
        ))}
      </View>

      <DashCard>
        <CardTitle
          icon="live"
          title={say('Live salon', 'अभी सैलून में')}
          right={wait !== null ? <Text style={styles.side}>{say(`Avg wait ${wait} min`, `औसत इंतज़ार ${wait} मिनट`)}</Text> : live ? <Text style={styles.side}>{say('No wait time yet', 'इंतज़ार का समय नहीं')}</Text> : undefined}
        />
        {live ? (
          <View style={styles.tiles}>
            <StatTile label={say('Waiting', 'इंतज़ार में')} value={String(live.waiting)} onPress={go.liveQueue} />
            <StatTile label={say('Assigned', 'असाइन')} value={live.assigned === null ? '—' : String(live.assigned)} onPress={go.liveQueue} />
            <StatTile label={say('In service', 'सर्विस में')} value={String(live.inService)} onPress={go.liveQueue} />
          </View>
        ) : loading ? <Skeleton style={styles.tilesSkeleton} /> : <Text style={styles.muted}>{say('Could not load the live numbers.', 'लाइव नंबर लोड नहीं हुए।')}</Text>}
      </DashCard>

      <DashCard>
        <CardTitle icon="chair" title={say('Capacity', 'क्षमता')} />
        {chairs && staff ? (
          <View style={styles.capacity}>
            <CapacityRow
              name={say('Chairs', 'कुर्सियाँ')}
              split={chairs}
              empty={say('No active chair yet', 'अभी कोई चालू कुर्सी नहीं')}
              words={say(`${chairs.available} of ${chairs.total} free`, `${chairs.total} में से ${chairs.available} खाली`)}
              onPress={() => go.shopSection('chairs')}
            />
            <CapacityRow
              name={say('Staff', 'स्टाफ़')}
              split={staff}
              empty={say('No staff on duty', 'ड्यूटी पर कोई स्टाफ़ नहीं')}
              words={`${say(`${staff.available} of ${staff.total} available`, `${staff.total} में से ${staff.available} उपलब्ध`)} · ${say(`${staff.busy} busy`, `${staff.busy} व्यस्त`)}`}
              onPress={() => (owner ? go.business('team') : go.liveQueue())}
            />
          </View>
        ) : loading && !capacityFailed ? <Skeleton style={styles.tilesSkeleton} /> : <Text style={styles.muted}>{say('Could not load chairs and staff.', 'कुर्सियाँ और स्टाफ़ लोड नहीं हुए।')}</Text>}
      </DashCard>

      {owner ? (
        <DashCard>
          <CardTitle icon="calendar" title={t.todaysBookings} />
          {today ? (
            <>
              <View style={styles.tiles}>
                <StatTile small label={say('Booked', 'कुल बुक')} value={String(today.total)} onPress={() => go.bookings('today')} />
                <StatTile small label={say('Upcoming', 'आने वाली')} value={String(today.upcoming)} onPress={() => go.bookings('today')} />
                <StatTile small label={say('Completed', 'पूरी हुई')} value={String(today.completed)} onPress={() => go.bookings('today')} />
              </View>
              <View style={[styles.tiles, styles.tilesNext]}>
                <StatTile small label={say('Cancelled', 'रद्द')} value={String(today.cancelled)} onPress={() => go.bookings('cancelled')} />
                <StatTile small label={say('No-show', 'नो-शो')} value={String(today.noShow)} onPress={() => go.bookings('no_show')} />
                <StatTile small label={say('Arrived / started', 'पहुँचे / शुरू')} value={String(today.inProgress)} onPress={() => go.bookings('today')} />
              </View>
              {next ? (
                <LinkRow
                  last
                  icon="clock"
                  onPress={go.daySchedule}
                  title={`${say('Next', 'अगली')}: ${clockTime(next.slotStart, overview.timezone, locale)} · ${next.serviceNames.join(' + ')}`}
                  note={[next.customerName ?? say('FastQue customer', 'FastQue ग्राहक'), next.staffName ?? say('Any staff', 'कोई भी स्टाफ़')].join(' · ')}
                />
              ) : (
                <LinkRow last icon="clock" onPress={go.daySchedule} title={say('No more appointments today', 'आज और कोई अपॉइंटमेंट नहीं')} note={say('See the day schedule', 'दिन का शेड्यूल देखें')} />
              )}
            </>
          ) : loading ? <Skeleton style={styles.tilesSkeleton} /> : (
            <LinkRow last onPress={() => go.bookings('today')} title={say('Open today’s bookings', 'आज की बुकिंग खोलें')} />
          )}
        </DashCard>
      ) : null}

      {/* The dashboard's own menu: these five stay here even though the tab bar and the Menu sheet repeat some. */}
      <DashCard style={styles.menu}>
        <Text accessibilityRole="header" style={styles.menuTitle}>{say('Menu', 'मेन्यू')}</Text>
        <LinkRow icon="calendar" title={t.tabBookings} onPress={go.bookingsTab} />
        <LinkRow icon="live" title={t.liveQueue} onPress={go.liveQueue} />
        <LinkRow icon="shop" title={t.manageShop} onPress={go.manageShop} />
        <LinkRow icon="chart" title={say('Business analytics', 'व्यावसायिक विश्लेषण')} onPress={go.analytics} />
        <LinkRow last icon="box" title={say('Inventory', 'इन्वेंटरी')} onPress={go.inventory} />
      </DashCard>

      {sheet === 'walkin' ? <WalkInSheet salonId={salonId} onClose={() => setSheet(null)} onAdded={() => void state.reload()} onOpenQueue={then(go.liveQueue)} onNewBooking={then(go.newBooking)} /> : null}
      {sheet === 'target' ? <TargetSheet salonId={salonId} current={overview?.dailyRevenueTarget ?? null} onClose={() => setSheet(null)} onSaved={state.setTarget} /> : null}
    </View>
  );
}

function locationWords(state: LocationNudge, say: ReturnType<typeof useSay>['say']): { title: string; note: string } {
  if (state === 'pending') return { title: say('Location approval pending', 'लोकेशन की मंज़ूरी बाकी'), note: say('Customers will see the distance once FastQue approves it.', 'FastQue की मंज़ूरी के बाद ग्राहकों को दूरी दिखेगी।') };
  if (state === 'rejected') return { title: say('Send shop location again', 'दुकान की लोकेशन फिर से भेजें'), note: say('The last one was not approved. Send it from inside the shop.', 'पिछली लोकेशन मंज़ूर नहीं हुई। दुकान के अंदर से भेजें।') };
  return { title: say('Set shop location', 'दुकान की लोकेशन सेट करें'), note: say('Customers cannot see how far your shop is.', 'ग्राहकों को दुकान की दूरी नहीं दिखती।') };
}

function RevenueCard({ state, onEditTarget, onOpen }: { state: OverviewState; onEditTarget: () => void; onOpen: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue } = useThemeTokens();
  const { say } = useSay();
  const { overview, loading } = state;
  if (!overview) return loading ? <Skeleton style={styles.revenueSkeleton} /> : null;
  const recorded = overview.kpis.recordedRevenueToday;
  // undefined = a server without targets yet: the target line is left out instead of failing on save.
  const target = overview.dailyRevenueTarget;
  const progress = targetProgress(recorded, target);
  const payments = overview.kpis.recordedPaymentsToday;
  const estimate = overview.revenue.estimatedServiceValueToday;
  return (
    <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={styles.revenue}>
      {/* Darkens the gradient so white text stays readable over its orange end. */}
      <View pointerEvents="none" style={styles.revenueShade} />
      <Pressable accessibilityRole="button" accessibilityLabel={`${say("Today's recorded revenue", 'आज दर्ज आय')}: ${money(recorded, overview.currency)}`} onPress={onOpen} style={({ pressed }) => [styles.revenueTop, pressed && styles.pressed]}>
        <View style={styles.revenueIcon}><OwnerIcon name="rupee" size={24} color={ON_ACCENT} /></View>
        <View style={styles.flex}>
          <Text style={styles.revenueLabel}>{say("Today's recorded revenue", 'आज दर्ज आय')}</Text>
          <Text style={styles.revenueValue} numberOfLines={1} adjustsFontSizeToFit>{money(recorded, overview.currency)}</Text>
          <Text style={styles.revenueNote}>
            {payments > 0 ? say(`${payments} ${payments === 1 ? 'payment' : 'payments'}, after refunds`, `${payments} भुगतान, रिफ़ंड घटाकर`) : say('No payments recorded today yet', 'आज अभी कोई भुगतान दर्ज नहीं')}
          </Text>
        </View>
      </Pressable>
      {target !== undefined ? (
        <View style={styles.target}>
          <Pressable accessibilityRole="button" accessibilityLabel={progress ? say('Change the daily target', 'रोज़ का लक्ष्य बदलें') : say('Set a daily target', 'रोज़ का लक्ष्य तय करें')} onPress={onEditTarget} style={({ pressed }) => [styles.targetRow, pressed && styles.pressed]}>
            <Text style={styles.targetText}>{progress ? `${say('Daily target', 'रोज़ का लक्ष्य')} ${money(target ?? 0, overview.currency)}` : say('Set a daily target', 'रोज़ का लक्ष्य तय करें')}</Text>
            <OwnerIcon name="edit" size={18} color={ON_ACCENT} />
          </Pressable>
          {progress ? (
            <View style={styles.progressRow}>
              <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.min(100, progress.percent) }} accessibilityLabel={say('Target reached', 'लक्ष्य पूरा')} style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progress.fill * 100}%` }]} />
              </View>
              <Text style={styles.progressText}>{`${progress.percent}%`}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {estimate > 0 ? <Text style={styles.revenueNote}>{say(`Services finished today are worth about ${money(estimate, overview.currency)} at listed prices. That is an estimate, not revenue.`, `आज पूरी हुई सर्विस की सूची-कीमत करीब ${money(estimate, overview.currency)} है। यह अनुमान है, आय नहीं।`)}</Text> : null}
    </GradientView>
  );
}

function CapacityRow({ name, split, words, empty, onPress }: { name: string; split: Split; words: string; empty: string; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const tokens = useThemeTokens();
  const tone = capacityTone(split);
  const text = split.total === 0 ? empty : words;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}: ${text}`} onPress={onPress} style={({ pressed }) => [styles.capacityRow, pressed && styles.pressed]}>
      <View style={styles.capacityHead}>
        <Text style={styles.capacityName}>{name}</Text>
        <Text style={[styles.capacityWords, split.total > 0 && tone !== 'good' && { color: toneColor(tokens, tone) }]}>{text}</Text>
      </View>
      {split.total > 0 ? <SplitBar split={split} tone={tone} label={`${name}: ${text}`} /> : null}
    </Pressable>
  );
}

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => StyleSheet.create({
  wrap: { gap: space[3] },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
  side: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 19, color: fastQue.textSecondary },
  pair: { flexDirection: 'row', gap: space[3] },
  quick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 10 },
  quickText: { flex: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  attention: { borderColor: resolved === 'light' ? 'rgba(179,107,0,0.45)' : 'rgba(255,195,104,0.45)', backgroundColor: resolved === 'light' ? '#fff7e8' : '#1f180d', paddingBottom: 4 },
  tiles: { flexDirection: 'row', gap: space[2] },
  tilesNext: { marginTop: space[2], marginBottom: 4 },
  tilesSkeleton: { height: 64, borderRadius: 14 },
  capacity: { gap: 6 },
  capacityRow: { minHeight: 44, justifyContent: 'center', gap: 5 },
  capacityHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space[2] },
  capacityName: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  capacityWords: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary },
  menu: { paddingBottom: 4 },
  menuTitle: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  revenueSkeleton: { height: 168, borderRadius: 20 },
  revenue: { borderRadius: 20, overflow: 'hidden', padding: 16, gap: 10 },
  revenueShade: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(40,0,30,0.30)' },
  revenueTop: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  revenueIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
  revenueLabel: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: ON_ACCENT },
  revenueValue: { fontFamily: font.bodyBold, fontSize: 32, lineHeight: 42, color: ON_ACCENT },
  revenueNote: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18, color: ON_ACCENT },
  target: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.45)', paddingTop: 4 },
  targetRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  targetText: { flex: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: ON_ACCENT },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.38)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 5, backgroundColor: '#5fe08f' },
  progressText: { minWidth: 40, textAlign: 'right', fontFamily: font.bodyBold, fontSize: fontSize.sm, color: ON_ACCENT },
});
