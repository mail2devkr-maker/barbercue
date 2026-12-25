import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { AppState, Pressable, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import {
  DASHBOARD_PATHS,
  SHOP_CLOSED_TODAY_MESSAGE,
  SalonSetupErrorCode,
  SalonStatus,
  type MorningTask,
  type OwnerBookingDetailDto,
  type OwnerBookingFilter,
  type PaginatedResult,
  type SalonStatusResultDto,
  type SalonSetupReadinessDto,
  type SalonTimezoneResultDto,
  readsHindi,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { getRealtimeSocket, joinSalonRoom, onReconnect } from '../../lib/realtime';
import { useSalon } from '../../lib/salon-context';
import { useUnreadNotificationCount } from '../../lib/notifications';
import { useLanguage } from '../../lib/language-context';
import { fastQue, font, fontSize, lineHeightFor, radius, space } from '../../lib/theme';
import { EmptyState, Skeleton, InlineError, NotificationBell, PremiumButton, PremiumCard, PremiumScreen, PremiumSectionHeader } from '../../components/ui';
import { OwnerShopHero } from '../../components/owner/OwnerShopHero';
import { showDashboardPanelLink } from '../../lib/owner-dashboard-layout';
import { CapacitySummaryPanel } from '../../components/dashboard/CapacitySummaryPanel';
import { OwnerOverviewPanel } from '../../components/owner/OwnerOverviewPanel';
import { Icon3D, type Icon3DTone } from '../../components/dashboard/Icon3D';
import { DASHBOARD_ART } from '../../components/dashboard/FloatingArt';
import { OwnerLocationNudge } from '../../components/owner/OwnerLocationNudge';
import { OwnerVisitChecks } from '../../components/owner/OwnerVisitChecks';
import { OwnerMorningReport } from '../../components/owner/OwnerMorningReport';
import type { OwnerTabParamList } from '../../navigation/OwnerNavigator';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';

const SUMMARY_COUNT_LIMIT = 50;

function bookingsPath(salonId: string): string {
  return `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.bookings}`;
}

// The dashboard-bookings API resolves `date` using the salon's IANA timezone. A rolling client
// UTC range was previously wrong around midnight and could count an adjacent day's cancellation.
// Fetching the existing owner-only timezone resource lets mobile request the exact salon day
// without making any country/device-timezone assumption.
function salonCalendarDate(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  const year = value('year');
  const month = value('month');
  const day = value('day');
  if (!year || !month || !day) throw new Error('Could not format salon date.');
  return `${year}-${month}-${day}`;
}

interface BookingSummary {
  today: string;
  upcoming: string;
  completedToday: string;
  cancelledNoShowToday: string;
}

async function fetchCount(
  salonId: string,
  filter: OwnerBookingFilter,
  date?: string,
): Promise<{ count: number; capped: boolean }> {
  const params = new URLSearchParams({ filter, limit: String(SUMMARY_COUNT_LIMIT) });
  if (date) params.set('date', date);
  const result = await apiFetch<PaginatedResult<OwnerBookingDetailDto>>(
    `${bookingsPath(salonId)}?${params}`,
  );
  return { count: result.items.length, capped: result.nextCursor !== null };
}

function formatCount(count: number, capped: boolean): string {
  return capped ? `${count}+` : String(count);
}

// Salon status is read from SalonWorkplaceDto (via useSalon) rather than re-fetched here — the
// workplaces list already carries it, and PATCH .../status returns the fresh value which this
// screen applies locally, matching the pattern the rest of the app uses (no redundant re-fetch).
export default function OwnerDashboardScreen() {
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<BottomTabNavigationProp<OwnerTabParamList>>();
  const { workplaces, loading, error, selectedSalonId, selectedSalon, selectSalon, reload } = useSalon();
  const [status, setStatus] = useState<string | null>(null);
  const [closedForToday, setClosedForToday] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<SalonSetupReadinessDto | null>(null);
  const [summary, setSummary] = useState<BookingSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const summaryRequestIdRef = useRef(0);
  // The shop-local day the counts belong to; when it changes the counts reload (daily reset).
  const summaryZoneRef = useRef<string | null>(null);
  const [summaryDate, setSummaryDate] = useState<string | null>(null);
  const unreadCount = useUnreadNotificationCount();
  const { t, language } = useLanguage();
  const [heroShown, setHeroShown] = useState(false);

  const loadSummary = useCallback(async () => {
    const requestId = ++summaryRequestIdRef.current;
    if (!selectedSalonId) {
      setSummary(null);
      setSummaryError(null);
      return;
    }

    setSummaryError(null);
    try {
      const timezone = await apiFetch<SalonTimezoneResultDto>(
        `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${selectedSalonId}/${DASHBOARD_PATHS.timezone}`,
      );
      if (requestId !== summaryRequestIdRef.current) return;
      // Owner report (14 Nov): shops with no saved timezone never saw today's counts. Use the
      // suggested zone, else India's single zone (Asia/Kolkata) — the same fallback the server uses.
      const zone =
        timezone.timezone ??
        timezone.suggestion?.timezone ??
        (timezone.countryCode === 'IN' ? 'Asia/Kolkata' : null);
      if (!zone) {
        setSummary(null);
        setSummaryError('Set your shop timezone to show accurate daily booking counts.');
        return;
      }
      summaryZoneRef.current = zone;
      setSummaryDate(salonCalendarDate(zone));
      const date = salonCalendarDate(zone);
      const [today, upcoming, completed, cancelled_, noShow] = await Promise.all([
        fetchCount(selectedSalonId, 'today'),
        fetchCount(selectedSalonId, 'upcoming'),
        fetchCount(selectedSalonId, 'completed', date),
        fetchCount(selectedSalonId, 'cancelled', date),
        fetchCount(selectedSalonId, 'no_show', date),
      ]);
      if (requestId !== summaryRequestIdRef.current) return;
      setSummary({
        today: formatCount(today.count, today.capped),
        upcoming: formatCount(upcoming.count, upcoming.capped),
        completedToday: formatCount(completed.count, completed.capped),
        cancelledNoShowToday: formatCount(
          cancelled_.count + noShow.count,
          cancelled_.capped || noShow.capped,
        ),
      });
    } catch {
      if (requestId !== summaryRequestIdRef.current) return;
      setSummary(null);
      setSummaryError('Could not load today’s booking counts.');
    }
  }, [selectedSalonId]);

  useFocusEffect(
    useCallback(() => {
      setStatus(selectedSalon?.status ?? null);
      setClosedForToday(selectedSalon?.isClosedForToday ?? false);
      setReadiness(null);
      setActionError(null);
    }, [selectedSalon]),
  );

  useFocusEffect(
    useCallback(() => {
      void loadSummary();
    }, [loadSummary]),
  );

  // Issue 4 (mobile stabilization mission) — reload() (useSalon) refetches workplaces/status,
  // loadSummary() refetches today's counts; the spinner tracks loadSummary since it's the slower,
  // more failure-prone of the two (reload() is effectively instant local-state from a cached list).
  async function handleRefresh() {
    setRefreshing(true);
    reload();
    await loadSummary();
    setRefreshing(false);
  }

  useEffect(() => {
    if (!selectedSalonId) return undefined;
    const socket = getRealtimeSocket();
    joinSalonRoom(selectedSalonId);
    const refresh = (payload: { salonId: string }) => {
      if (payload.salonId === selectedSalonId) void loadSummary();
    };
    socket.on('booking.created', refresh);
    socket.on('booking.cancelled', refresh);
    const unsubscribeReconnect = onReconnect(() => void loadSummary());
    return () => {
      socket.off('booking.created', refresh);
      socket.off('booking.cancelled', refresh);
      unsubscribeReconnect();
    };
  }, [selectedSalonId, loadSummary]);

  // Owner report (14 Nov): "today" counts must update daily. The app can stay open (or sit in the
  // background) across midnight, and coming back from the background is not a screen focus — so
  // reload when the app returns to the foreground on a new shop day, and once a minute check
  // whether the shop's day has rolled over while the dashboard is open.
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const rollIfNewDay = () => {
      const zone = summaryZoneRef.current;
      if (!zone || !summaryDate) return;
      if (salonCalendarDate(zone) !== summaryDate) void loadSummary();
    };
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        reloadRef.current();
        void loadSummary();
      }
    });
    const timer = setInterval(rollIfNewDay, 60_000);
    return () => {
      appState.remove();
      clearInterval(timer);
    };
  }, [summaryDate, loadSummary]);

  async function toggleStatus(next: 'ACTIVE' | 'SUSPENDED') {
    if (!selectedSalonId) return;
    setUpdating(true);
    setActionError(null);
    setReadiness(null);
    try {
      const result = await apiFetch<SalonStatusResultDto>(
        `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${selectedSalonId}/${DASHBOARD_PATHS.status}`,
        { method: 'PATCH', body: JSON.stringify({ status: next }) },
      );
      setStatus(result.status);
      setClosedForToday(result.isClosedForToday ?? false);
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.code === SalonSetupErrorCode.SALON_SETUP_INCOMPLETE) {
        setReadiness((err.details as SalonSetupReadinessDto | undefined) ?? null);
        setActionError(err.message);
      } else {
        setActionError(err instanceof ApiError ? err.message : 'Could not update shop status.');
      }
    } finally {
      setUpdating(false);
    }
  }

  if (loading) {
    return (
      <PremiumScreen>
        <Skeleton style={styles.skeleton} />
      </PremiumScreen>
    );
  }
  if (error) {
    return (
      <PremiumScreen scroll={false}>
        <InlineError message={error} />
      </PremiumScreen>
    );
  }
  if (workplaces.length === 0) {
    return (
      <PremiumScreen scroll={false}>
        <EmptyState title={t.noShopsYetTitle} message={t.registerShopHint} />
      </PremiumScreen>
    );
  }

  const hiLang = readsHindi(language);
  const quickLinks: Array<{ key: string; title: string; art?: ImageSourcePropType; glyph?: string; tone: Icon3DTone; onPress: () => void }> = [
    { key: 'bookings', title: t.tabBookings, art: DASHBOARD_ART.calendar, tone: 'pink', onPress: () => navigation.navigate('OwnerBookingsTab', undefined) },
    { key: 'queue', title: t.liveQueue, art: DASHBOARD_ART.live, tone: 'purple', onPress: () => navigation.navigate('OwnerQueueTab') },
    { key: 'shop', title: t.manageShop, glyph: '🏪', tone: 'blue', onPress: () => navigation.navigate('OwnerShopTab') },
    { key: 'analytics', title: hiLang ? hiText('व्यावसायिक विश्लेषण') : 'Business analytics', glyph: '📊', tone: 'green', onPress: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'analytics' } }) },
    ...(showDashboardPanelLink('report')
      ? [{ key: 'report', title: hiLang ? hiText('आय रिपोर्ट') : 'Revenue report', glyph: '💰', tone: 'gold' as Icon3DTone, onPress: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'report' } }) }]
      : []),
    { key: 'inventory', title: hiLang ? hiText('इन्वेंटरी') : 'Inventory', glyph: '📦', tone: 'purple', onPress: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerInventory' }) },
    ...(showDashboardPanelLink('cancellations')
      ? [{ key: 'cancellations', title: hiLang ? hiText('रद्दीकरण') : 'Cancellations', glyph: '✖️', tone: 'pink' as Icon3DTone, onPress: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'cancellations' } }) }]
      : []),
    ...(showDashboardPanelLink('reviews')
      ? [{ key: 'reviews', title: hiLang ? hiText('समीक्षाएँ') : 'Reviews', glyph: '⭐', tone: 'gold' as Icon3DTone, onPress: () => navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'reviews' } }) }]
      : []),
  ];

  const openTask = (task: MorningTask) => {
    if (task === 'visit_checks') navigation.navigate('OwnerBookingsTab');
    else if (task === 'location') navigation.navigate('OwnerShopTab', { screen: 'OwnerShop', params: { openLocation: true }, initial: false });
    else if (task === 'win_back') navigation.navigate('OwnerShopTab', { screen: 'OwnerCustomers', initial: false });
    else if (task === 'photos') navigation.navigate('OwnerShopTab', { screen: 'OwnerPhotosVideos', initial: false });
    else if (task === 'share') navigation.navigate('OwnerShopTab', { screen: 'OwnerQrPoster', initial: false });
    else navigation.navigate('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: task === 'offer' ? 'offers' : 'invoices' }, initial: false });
  };

  // The bell sits in the top-right corner of the cover hero when a cover photo is shown, else in the
  // header row (owner report 16 Nov: it had dropped below the hero).
  const bell = (
    <NotificationBell
      unreadCount={unreadCount}
      onPress={() => navigation.navigate('OwnerAccountTab', { screen: 'Notifications', initial: false })}
    />
  );

  return (
    <PremiumScreen refreshing={refreshing} onRefresh={() => void handleRefresh()}>
      {selectedSalonId && selectedSalon && (
        <OwnerShopHero
          salonId={selectedSalonId}
          name={selectedSalon.name}
          onShownChange={setHeroShown}
          topRight={bell}
        />
      )}

      <View style={styles.headerRow}>
        <PremiumSectionHeader eyebrow={t.ownerEyebrow} title={t.dashboardTitle} />
        {!heroShown && bell}
      </View>

      {workplaces.length > 1 && (
        <View style={styles.pickerRow}>
          {workplaces.map((w) => (
            <Pressable
              key={w.id}
              style={[styles.pickerChip, w.id === selectedSalonId && styles.pickerChipActive]}
              onPress={() => selectSalon(w.id)}
            >
              <Text style={[styles.pickerChipText, w.id === selectedSalonId && styles.pickerChipTextActive]}>{w.name}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {selectedSalon && (
        <PremiumCard strong style={styles.card}>
          <Text style={styles.salonName}>{selectedSalon.name}</Text>
          <Text style={styles.salonStatus}>
            {t.statusPrefix}{closedForToday ? SHOP_CLOSED_TODAY_MESSAGE : status ?? selectedSalon.status}
          </Text>

          {actionError && <InlineError message={actionError} />}
          {readiness && (
            <View style={styles.readinessList}>
              <Text style={styles.readinessItem}>{readiness.hasActiveService ? '✓' : '○'} {t.activeService}</Text>
              <Text style={styles.readinessItem}>{readiness.hasActiveChair ? '✓' : '○'} {t.activeChair}</Text>
              <Text style={styles.readinessItem}>{readiness.hasActiveStaff ? '✓' : '○'} {t.activeBarber}</Text>
            </View>
          )}

          {(status ?? selectedSalon.status) === SalonStatus.ACTIVE && !closedForToday ? (
            <PremiumButton title={t.closeShop} variant="secondary" onPress={() => void toggleStatus('SUSPENDED')} loading={updating} style={styles.actionButton} />
          ) : (
            <PremiumButton title={t.openShop} onPress={() => void toggleStatus('ACTIVE')} loading={updating} style={styles.actionButton} />
          )}
        </PremiumCard>
      )}

      {selectedSalonId && (
        <OwnerLocationNudge
          salonId={selectedSalonId}
          language={language}
          onSetLocation={() => navigation.navigate('OwnerShopTab', { screen: 'OwnerShop', params: { openLocation: true } })}
        />
      )}

      {selectedSalonId && <OwnerVisitChecks key={selectedSalonId} salonId={selectedSalonId} language={language} />}

      {selectedSalonId && <OwnerMorningReport key={`report-${selectedSalonId}`} salonId={selectedSalonId} language={language} onTask={openTask} />}

      {selectedSalonId && <CapacitySummaryPanel salonId={selectedSalonId} />}

      {summaryError && <InlineError message={summaryError} />}

      {summary && (
        <View style={styles.summaryGrid}>
          <Pressable
            style={styles.summaryTile}
            onPress={() => navigation.navigate('OwnerBookingsTab', { filter: 'today' })}
          >
            <Text style={styles.summaryValue}>{summary.today}</Text>
            <Text style={styles.summaryLabel}>{t.todaysBookings}</Text>
          </Pressable>
          <Pressable
            style={styles.summaryTile}
            onPress={() => navigation.navigate('OwnerBookingsTab', { filter: 'upcoming' })}
          >
            <Text style={styles.summaryValue}>{summary.upcoming}</Text>
            <Text style={styles.summaryLabel}>{t.filterUpcoming}</Text>
          </Pressable>
          <Pressable
            style={styles.summaryTile}
            onPress={() => navigation.navigate('OwnerBookingsTab', { filter: 'completed' })}
          >
            <Text style={styles.summaryValue}>{summary.completedToday}</Text>
            <Text style={styles.summaryLabel}>{t.completedTodayLabel}</Text>
          </Pressable>
          <Pressable
            style={styles.summaryTile}
            onPress={() => navigation.navigate('OwnerBookingsTab', { filter: 'cancelled' })}
          >
            <Text style={styles.summaryValue}>{summary.cancelledNoShowToday}</Text>
            <Text style={styles.summaryLabel}>{t.cancelledNoShowToday}</Text>
          </Pressable>
        </View>
      )}

      {/* Website parity: the same overview cards as the website's Dashboard, from the same server numbers. */}
      {selectedSalonId && <OwnerOverviewPanel salonId={selectedSalonId} language={language} />}

      {/* Owner (6 Dec): same premium look as the customer dashboard — 3D icon, title beside it,
          gold arrow; no hint lines. Destinations unchanged. */}
      <View style={styles.quickGrid}>
        {quickLinks.map((q, i) => (
          <Pressable
            key={q.key}
            accessibilityRole="button"
            accessibilityLabel={q.title}
            style={({ pressed }) => [styles.quickCard, i % 2 === 1 && styles.quickCardPink, pressed && styles.pressed]}
            onPress={q.onPress}
          >
            <Icon3D art={q.art} glyph={q.glyph} tone={q.tone} size={44} />
            <Text style={styles.quickTitle} numberOfLines={2}>{q.title}</Text>
            <View style={styles.go}><Text style={styles.goText}>›</Text></View>
          </Pressable>
        ))}
      </View>
    </PremiumScreen>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[2] },
  skeleton: { height: 140, borderRadius: radius.lg },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[4] },
  // Owner (6 Dec): premium tiles (purple glass, gold numbers) in every theme, like the customer dashboard.
  summaryTile: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: '#1f0c3b',
    borderWidth: 1,
    borderColor: 'rgba(139,61,255,0.7)',
    borderRadius: 18,
    padding: space[3],
    shadowColor: '#8b3dff',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  summaryValue: { fontFamily: font.displaySemiBold, fontSize: 26, lineHeight: 32, color: '#f6c453' },
  summaryLabel: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: 'rgba(236,225,255,0.8)', marginTop: 2 },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[4] },
  pickerChip: {
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: fastQue.border,
  },
  pickerChipActive: { borderColor: fastQue.borderStrong, backgroundColor: 'rgba(242,41,125,0.14)' },
  pickerChipText: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
  pickerChipTextActive: { color: fastQue.pink },
  card: { marginBottom: space[4] },
  salonName: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, color: fastQue.text },
  salonStatus: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.textSecondary, marginTop: space[1], marginBottom: space[3] },
  readinessList: { marginBottom: space[3] },
  readinessItem: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textSecondary, marginBottom: 2 },
  actionButton: { marginTop: space[1] },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3], marginBottom: space[4] },
  quickCard: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingLeft: 12,
    paddingRight: 44,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(139,61,255,0.75)',
    backgroundColor: '#1f0c3b',
    shadowColor: '#8b3dff',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
    overflow: 'hidden',
  },
  quickCardPink: { borderColor: 'rgba(255,46,147,0.8)', backgroundColor: '#330a26', shadowColor: '#ff2e93' },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.92 },
  quickTitle: { flex: 1, fontFamily: font.bodySemiBold, fontSize: 14, lineHeight: 18, color: '#ffffff' },
  go: { position: 'absolute', right: 10, top: '50%', marginTop: -14, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f6c453' },
  goText: { fontSize: 20, lineHeight: 22, fontWeight: '900', color: '#1b0f00', marginTop: -2 },
});
