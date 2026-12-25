import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useLanguage } from '../../../lib/language-context';
import type { LocationNudge } from '../../../lib/location-proposal';
import { attentionItems, capacityTone, chairSplit, clockTime, liveCounts, money, staffSplit, targetProgress, type Split } from '../../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, space } from '../../../lib/theme';
import { ON_ACCENT, useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { InlineError, Skeleton } from '../../ui';
import { OwnerMorningReport } from '../OwnerMorningReport';
import { OwnerVisitChecks } from '../OwnerVisitChecks';
import type { OverviewState } from './data';
import { CardTitle, DashCard, DetailSheet, LinkRow, OwnerIcon, SplitBar, StatTile, TextLink, toneColor, useGold, useSay, type OwnerIconName } from './parts';
import type { DashboardTargets } from './targets';
import { TargetSheet } from './TargetSheet';
import { WalkInSheet } from './WalkInSheet';

const REVENUE_BACKGROUND = require('../../../assets/owner/revenue-bg.jpg');

export function OverviewTab({ salonId, owner, state, go }: { salonId: string; owner: boolean; state: OverviewState; go: DashboardTargets }) {
  const styles = useThemedStyles(makeStyles);
  const tokens = useThemeTokens();
  const { t, language } = useLanguage();
  const { say, locale } = useSay();
  const [sheet, setSheet] = useState<'walkin' | 'target' | 'missed' | null>(null);
  // Four tiles do not fit beside each other on the narrowest phones.
  const narrow = useWindowDimensions().width < 350;
  const { overview, capacity, location, overviewError, capacityFailed, loading } = state;
  const then = (open: () => void) => () => { setSheet(null); open(); };

  const live = liveCounts(overview, capacity);
  const chairs = chairSplit(capacity);
  const staff = staffSplit(capacity);
  const today = overview?.bookingsToday;
  const next = overview?.nextAppointment;
  const alerts = owner ? attentionItems(overview, location) : [];
  const nextTitle = next && overview ? `${clockTime(next.slotStart, overview.timezone, locale)} · ${next.serviceNames.join(' + ')}` : '';
  const nextPeople = next ? [next.customerName ?? say('FastQue customer', 'FastQue ग्राहक'), next.staffName ?? say('Any staff', 'कोई भी स्टाफ़')].join(' · ') : '';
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
          <CardTitle gold icon="alert" title={say('Needs attention', 'ध्यान दें')} />
          {alerts.map((id, i) => {
            const last = i === alerts.length - 1;
            if (id === 'unpaid' && overview) {
              const count = overview.revenue.unpaidInvoiceCount;
              return <LinkRow key={id} icon="receipt" last={last} onPress={() => go.business('invoices')} lead={money(overview.revenue.unpaidInvoiceTotal, overview.currency)} title={`${say('payment due', 'भुगतान बाकी')} · ${count} ${say(count === 1 ? 'invoice' : 'invoices', 'इनवॉइस')}`} />;
            }
            if (id === 'location' && location) return <LinkRow key={id} icon="pin" last={last} onPress={go.shopLocation} title={locationWords(location, say)} />;
            const count = overview?.lowStockCount ?? 0;
            return <LinkRow key={id} icon="box" last={last} onPress={go.lowStock} title={`${say('Low stock', 'स्टॉक कम है')} · ${count} ${say(count === 1 ? 'product' : 'products', 'उत्पाद')}`} />;
          })}
        </DashCard>
      ) : null}

      <OwnerVisitChecks salonId={salonId} language={language} />

      <View style={styles.pair}>
        {([['walkin', say('Add walk-in', 'वॉक-इन जोड़ें'), () => setSheet('walkin')], ['calendar', say('New booking', 'नई बुकिंग'), go.newBooking]] as const).map(([icon, title, open]) => (
          <DashCard key={icon} label={title} onPress={open} style={styles.quick}>
            <OwnerIcon name={icon} size={30} />
            <Text style={styles.quickText}>{title}</Text>
          </DashCard>
        ))}
      </View>

      <OwnerMorningReport salonId={salonId} language={language} onTask={go.morningTask} />

      <DashCard>
        <CardTitle icon="walkin" title={say('Live salon', 'अभी सैलून में')} />
        {live ? (
          <>
          <View style={styles.tiles}>
            <StatTile label={say('Waiting', 'इंतज़ार में')} value={String(live.waiting)} onPress={go.liveQueue} />
            <StatTile label={say('Assigned', 'असाइन')} value={live.assigned === null ? '—' : String(live.assigned)} onPress={go.liveQueue} />
            <StatTile label={say('In service', 'सर्विस में')} value={String(live.inService)} onPress={go.liveQueue} />
          </View>
          <View style={styles.wait}>
            <OwnerIcon name="clock" size={22} />
            <Text style={styles.waitText}>{wait === null ? say('No wait time yet', 'इंतज़ार का समय नहीं') : <>{say('Avg wait', 'औसत इंतज़ार')}  <Text style={styles.strong}>{say(`${wait} min`, `${wait} मिनट`)}</Text></>}</Text>
          </View>
          </>
        ) : loading ? <Skeleton style={styles.tilesSkeleton} /> : <Text style={styles.muted}>{say('Could not load the live numbers.', 'लाइव नंबर लोड नहीं हुए।')}</Text>}
      </DashCard>

      <DashCard>
        <CardTitle icon="layers" title={say('Capacity', 'क्षमता')} />
        {chairs && staff ? (
          <View style={styles.capacity}>
            <CapacityRow
              icon="chair"
              name={say('Chairs', 'कुर्सियाँ')}
              after={say('free', 'खाली')}
              split={chairs}
              empty={say('No active chair yet', 'अभी कोई चालू कुर्सी नहीं')}
              words={say(`${chairs.available} of ${chairs.total} free`, `${chairs.total} में से ${chairs.available} खाली`)}
              onPress={() => go.shopSection('chairs')}
            />
            <CapacityRow
              icon="group"
              last
              name={say('Staff', 'स्टाफ़')}
              after={say('available', 'उपलब्ध')}
              busy={say(`${staff.busy} busy`, `${staff.busy} व्यस्त`)}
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
              <View style={[styles.tiles, styles.bookingTiles, narrow && styles.wrapTiles]}>
                <StatTile small style={narrow && styles.half} label={say('Booked', 'कुल बुक')} value={String(today.total)} onPress={() => go.bookings('today')} />
                <StatTile small style={narrow && styles.half} label={say('Upcoming', 'आने वाली')} value={String(today.upcoming)} onPress={() => go.bookings('today')} />
                <StatTile small style={narrow && styles.half} label={say('Done', 'पूरी हुई')} value={String(today.completed)} onPress={() => go.bookings('today')} />
                <StatTile small style={narrow && styles.half} label={say('Cancelled / no-show', 'रद्द / नो-शो')} value={String(today.cancelled + today.noShow)} onPress={() => setSheet('missed')} />
              </View>
              {today.inProgress > 0 ? <Text style={styles.arrived}>{say(`${today.inProgress} arrived or started`, `${today.inProgress} पहुँचे या शुरू हुए`)}</Text> : null}
            </>
          ) : loading ? <Skeleton style={styles.tilesSkeleton} /> : (
            <LinkRow last onPress={() => go.bookings('today')} title={say('Open today’s bookings', 'आज की बुकिंग खोलें')} />
          )}
        </DashCard>
      ) : null}

      {owner && today ? (
        <DashCard onPress={go.daySchedule} label={next ? `${say('Next appointment', 'अगला अपॉइंटमेंट')}: ${nextTitle}, ${nextPeople}` : say('No more appointments today. Opens the day schedule', 'आज और कोई अपॉइंटमेंट नहीं। दिन का शेड्यूल खोलता है')} style={styles.next}>
          <OwnerIcon name="calendar" size={24} />
          <View style={styles.flex}>
            <Text style={styles.nextHead}>{say('Next appointment', 'अगला अपॉइंटमेंट')}</Text>
            {next ? (
              <>
                <Text style={styles.nextTitle}>{nextTitle}</Text>
                <Text style={styles.nextPeople}>{nextPeople}</Text>
              </>
            ) : <Text style={styles.nextPeople}>{say('No more appointments today', 'आज और कोई अपॉइंटमेंट नहीं')}</Text>}
          </View>
          <OwnerIcon name="next" size={20} color={tokens.fastQue.text} />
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
      {sheet === 'missed' && today ? (
        <DetailSheet visible title={say('Cancelled / no-show', 'रद्द / नो-शो')} onClose={() => setSheet(null)}>
          <DashCard>
            <LinkRow icon="cancel" title={say('Cancelled today', 'आज रद्द')} value={String(today.cancelled)} onPress={then(() => go.bookings('cancelled'))} />
            <LinkRow last icon="missed" title={say('No-show today', 'आज नो-शो')} value={String(today.noShow)} onPress={then(() => go.bookings('no_show'))} />
          </DashCard>
        </DetailSheet>
      ) : null}
    </View>
  );
}

function locationWords(state: LocationNudge, say: ReturnType<typeof useSay>['say']): string {
  if (state === 'pending') return say('Location approval pending', 'लोकेशन की मंज़ूरी बाकी');
  if (state === 'rejected') return say('Location not approved, send it again', 'लोकेशन मंज़ूर नहीं हुई, फिर से भेजें');
  return say('Set shop location', 'दुकान की लोकेशन सेट करें');
}

/** Amounts in lakhs and above get smaller type, so the whole number stays visible beside the target. */
const fitted = (text: string, size: number) => Math.round(size * (text.length <= 7 ? 1 : text.length <= 9 ? 0.8 : 0.65));

function RevenueCard({ state, onEditTarget, onOpen }: { state: OverviewState; onEditTarget: () => void; onOpen: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { say } = useSay();
  const { overview, loading } = state;
  if (!overview) return loading ? <Skeleton style={styles.revenueSkeleton} /> : null;
  const recorded = overview.kpis.recordedRevenueToday;
  // undefined = a server without targets yet: the target is left out instead of failing on save.
  const target = overview.dailyRevenueTarget;
  const progress = targetProgress(recorded, target);
  return (
    <View style={styles.revenue}>
      <Image source={REVENUE_BACKGROUND} accessible={false} fadeDuration={0} resizeMode="stretch" style={styles.revenueBackground} />
      {/* Read out as part of the amount below, whose touch area reaches up over this line. */}
      <View style={styles.revenueHead} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <OwnerIcon name="rupee" size={24} color="#fbd050" />
        <Text style={styles.revenueLabel}>{say("Today's recorded revenue", 'आज दर्ज आय')}</Text>
      </View>
      <View style={styles.revenueRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${say("Today's recorded revenue", 'आज दर्ज आय')}: ${money(recorded, overview.currency)}`} onPress={onOpen} hitSlop={{ top: 36 }} style={({ pressed }) => [styles.flex, pressed && styles.pressed]}>
          <Text style={[styles.revenueValue, { fontSize: fitted(money(recorded, overview.currency), 34) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(recorded, overview.currency)}</Text>
        </Pressable>
        {target !== undefined ? (
          <Pressable accessibilityRole="button" accessibilityLabel={progress ? say('Change the daily target', 'रोज़ का लक्ष्य बदलें') : say('Set a daily target', 'रोज़ का लक्ष्य तय करें')} onPress={onEditTarget} style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
            <View style={styles.targetWords}>
              <Text style={styles.targetLabel}>{progress ? say('Daily target', 'रोज़ का लक्ष्य') : say('Set a daily target', 'रोज़ का लक्ष्य तय करें')}</Text>
              {progress ? <Text style={[styles.targetValue, { fontSize: fitted(money(target ?? 0, overview.currency), 18) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{money(target ?? 0, overview.currency)}</Text> : null}
            </View>
            <OwnerIcon name="edit" size={22} color="#fbd050" />
          </Pressable>
        ) : null}
      </View>
      {progress ? (
        <View style={styles.progressRow}>
          <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.min(100, progress.percent) }} accessibilityLabel={say('Target reached', 'लक्ष्य पूरा')} style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress.fill * 100}%` }]} />
          </View>
          <Text style={styles.progressText}>{`${progress.percent}%`}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** `words` is what a screen reader says; the row shows the same numbers in colour: "5 / 9 free". */
function CapacityRow({ icon, name, split, words, after, busy, empty, last = false, onPress }: { icon: OwnerIconName; name: string; split: Split; words: string; after: string; busy?: string; empty: string; last?: boolean; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const tokens = useThemeTokens();
  const gold = useGold();
  const tone = capacityTone(split);
  const text = split.total === 0 ? empty : words;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}: ${text}`} onPress={onPress} style={({ pressed }) => [styles.capacityRow, !last && styles.capacityLine, pressed && styles.pressed]}>
      <OwnerIcon name={icon} size={30} />
      <View style={styles.capacityBody}>
        <View style={styles.capacityHead}>
          <Text style={styles.capacityName}>{name}</Text>
          {split.total === 0 ? <Text style={styles.capacityWords}>{empty}</Text> : (
            <Text style={styles.capacityWords}>
              <Text style={[styles.strong, { color: toneColor(tokens, tone) }]}>{split.available}</Text>
              <Text style={styles.strong}>{` / ${split.total}`}</Text>
              {` ${after}`}
              {busy ? <>{' · '}<Text style={{ color: gold }}>{busy}</Text></> : null}
            </Text>
          )}
        </View>
        {split.total > 0 ? <SplitBar split={split} tone={tone} showBusy={busy !== undefined} label={`${name}: ${text}`} /> : null}
      </View>
    </Pressable>
  );
}

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => {
  const line = resolved === 'light' ? fastQue.border : 'rgba(255,255,255,0.20)';
  return StyleSheet.create({
  wrap: { gap: space[3] },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
  strong: { fontFamily: font.bodyBold, color: fastQue.text },
  wait: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: line },
  waitText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  pair: { flexDirection: 'row', gap: space[3] },
  quick: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 72, paddingVertical: 8 },
  quickText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text, textAlign: 'center' },
  attention: { borderColor: resolved === 'light' ? 'rgba(179,107,0,0.45)' : 'rgba(251,190,80,0.65)', backgroundColor: resolved === 'light' ? '#fff7e8' : '#21150c', paddingBottom: 2 },
  tiles: { flexDirection: 'row', gap: space[2] },
  bookingTiles: { marginHorizontal: -4 },
  wrapTiles: { flexWrap: 'wrap' },
  half: { flexBasis: '45%' },
  arrived: { marginTop: 6, fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 18, color: fastQue.textSecondary },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nextHead: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  nextTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  nextPeople: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary },
  tilesSkeleton: { height: 64, borderRadius: 14 },
  capacity: { gap: 8 },
  capacityRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 14 },
  capacityLine: { paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: line },
  capacityBody: { flex: 1, minWidth: 0, gap: 4 },
  capacityHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space[2] },
  capacityName: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  capacityWords: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  menu: { paddingBottom: 4 },
  menuTitle: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
  revenueSkeleton: { height: 130, borderRadius: 16 },
  revenue: { borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,60,130,0.55)', paddingVertical: 10, paddingHorizontal: 14, gap: 4 },
  revenueBackground: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  revenueRow: { flexDirection: 'row', alignItems: 'flex-end' },
  revenueHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  revenueLabel: { flex: 1, fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: ON_ACCENT },
  revenueValue: { fontFamily: font.bodyBold, fontSize: 34, lineHeight: 46, color: ON_ACCENT },
  target: { maxWidth: '45%', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.4)' },
  targetWords: { flexShrink: 1 },
  targetLabel: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 18, color: ON_ACCENT },
  targetValue: { fontFamily: font.bodyBold, fontSize: 18, lineHeight: 25, color: ON_ACCENT },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 13, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 7, backgroundColor: '#5cec6a' },
  progressText: { minWidth: 40, textAlign: 'right', fontFamily: font.bodyBold, fontSize: fontSize.sm, color: ON_ACCENT },
  });
};
