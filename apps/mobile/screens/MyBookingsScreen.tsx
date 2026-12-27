import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { FlatList, Image, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { QueueFeedbackCard } from '../components/queue/QueueFeedbackCard';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BOOKING_PATHS, Language, QUEUE_ENTRIES_HISTORY_PATH, QUEUE_ENTRIES_PATH, formatBookingArrivalTime, formatMoney, formatZonedDateTime, isCustomerBookingActionable, telHrefFor, readsHindi } from '@barbercue/shared';
import type { BookingDetailDto, CustomerQueueHistoryItemDto, PaginatedResult } from '@barbercue/shared';
import { apiFetch, ApiError } from '../lib/api';
import { openDirections } from '../lib/booking-actions';
import { dateLocaleFor } from '../lib/date-locale';
import { useRebook } from '../lib/use-rebook';
import { useLanguage } from '../lib/language-context';
import { color, font, fontSize, lineHeightFor, radius, space } from '../lib/theme';
import { Icon3D } from '../components/dashboard/Icon3D';
import { DASHBOARD_ART } from '../components/dashboard/FloatingArt';
import { GradientView } from '../components/ui/GradientView';
import { Screen, SectionHeader, Skeleton, EmptyState, InlineError, Button } from '../components/ui';
import type { UiStrings } from '@barbercue/shared';
import type { BookingsStackParamList } from '../navigation/types';
import { useThemedStyles, useThemeTokens, type ThemeTokens, type LightTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';
import { TipEntry } from '../components/tips/TipEntry';

type Props = NativeStackScreenProps<BookingsStackParamList, 'MyBookings'>;

function loadPage(cursor?: string): Promise<PaginatedResult<BookingDetailDto>> {
  const query = cursor ? `?cursor=${cursor}` : '';
  return apiFetch<PaginatedResult<BookingDetailDto>>(`${BOOKING_PATHS.bookings}/${BOOKING_PATHS.mine}${query}`);
}

function statusLabel(t: UiStrings, status: string): string {
  const labels: Record<string, string> = {
    CONFIRMED: t.statusConfirmed,
    PENDING_PAYMENT: t.statusPendingPayment,
    CANCELLED: t.statusCancelled,
    COMPLETED: t.statusCompleted,
    NO_SHOW: t.statusNoShow,
  };
  return labels[status] ?? status;
}

type HistoryView = 'bookings' | 'queue';

function queueStatusLabel(status: string, hi: boolean): string {
  const labels: Record<string, [string, string]> = {
    WAITING: ['Waiting', 'इंतज़ार में'],
    CALLED: ['Called', 'बुलाया गया'],
    IN_SERVICE: ['In service', 'सेवा जारी'],
    COMPLETED: ['Completed', 'पूरा हुआ'],
    CANCELLED: ['Left queue', 'कतार छोड़ी'],
    NO_SHOW: ['Missed', 'नहीं पहुंचे'],
    EXPIRED: ['Expired', 'समय समाप्त'],
  };
  const pair = labels[status];
  return pair ? hiText(pair[hi ? 1 : 0]) : status;
}

function queueStatusColors(color: LightTokens, status: string): { fg: string; bg: string } {
  if (status === 'WAITING' || status === 'CALLED' || status === 'IN_SERVICE') return { fg: color.success, bg: color.successSoft };
  if (status === 'COMPLETED') return { fg: color.ink, bg: color.goldSoft };
  return { fg: color.muted, bg: color.border };
}

/** One Live Queue visit (owner report 14 Nov: customers had no Live Queue history). */
function QueueVisitCard({ visit }: { visit: CustomerQueueHistoryItemDto }) {
  const [rating, setRating] = useState(false);
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const colors = queueStatusColors(color, visit.status);
  const joined = formatZonedDateTime(visit.joinedAt, visit.salonTimezone ?? 'Asia/Kolkata', dateLocaleFor(language), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <View style={styles.card} testID="queue-history-item">
      <View style={styles.cardRow}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {(hi ? hiText('टोकन #') : 'Token #') + visit.tokenNumber}
        </Text>
        <View style={[styles.statusPill, { backgroundColor: colors.bg }]}>
          <Text style={[styles.statusPillText, { color: colors.fg }]}>{queueStatusLabel(visit.status, hi)}</Text>
        </View>
      </View>
      <Text style={styles.cardSalon}>{visit.salonName}</Text>
      {visit.serviceName ? <Text style={styles.cardMeta}>{visit.serviceName}</Text> : null}
      <Text style={styles.cardMeta}>{(hi ? hiText('कतार में जुड़े: ') : 'Joined: ') + joined}</Text>
      {visit.status === 'COMPLETED' ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: rating }}
            onPress={() => setRating((v) => !v)}
            style={styles.rateVisitButton}
            testID="rate-visit-button"
          >
            <Text style={styles.rateVisitText}>{rating ? (hi ? hiText('बंद करें') : 'Close') : hi ? hiText('⭐ अपनी विज़िट को रेट करें') : '⭐ Rate your visit'}</Text>
          </Pressable>
          {rating ? <QueueFeedbackCard entryId={visit.id} /> : null}
          <TipEntry source={{ queueEntryId: visit.id }} />
        </>
      ) : null}
    </View>
  );
}

// Owner design (6 Dec): premium dark booking card — salon art, status, call / directions / new
// booking, barber + price, cancel / reschedule, "View details". Same data and actions as before.
const ACTION_ICON = {
  phone: require('../assets/actions/phone.png'),
  pin: require('../assets/actions/pin.png'),
  repeat: require('../assets/actions/repeat.png'),
  cancel: require('../assets/actions/cancel.png'),
  calendar: require('../assets/actions/calendar.png'),
} as const;

function CardButton({
  title,
  icon,
  variant,
  onPress,
  loading,
}: {
  title: string;
  icon: keyof typeof ACTION_ICON;
  variant: 'pink' | 'light' | 'sunset' | 'dark' | 'purple';
  onPress: () => void;
  loading?: boolean;
}) {
  const inner = (
    <>
      <Image source={ACTION_ICON[icon]} style={cardStyles.btnIcon} resizeMode="contain" />
      <Text style={[cardStyles.btnText, variant === 'light' && cardStyles.btnTextDark]} numberOfLines={1}>
        {loading ? '…' : title}
      </Text>
    </>
  );
  const gradient: readonly [string, string] | null =
    variant === 'pink' ? ['#ff2e93', '#d1086f'] : variant === 'sunset' ? ['#ff2e93', '#ff7a45'] : variant === 'purple' ? ['#5b2bd6', '#8b3dff'] : null;
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [cardStyles.btn, pressed && cardStyles.pressed]}
    >
      {gradient ? (
        <GradientView colors={gradient} style={cardStyles.btnFill}>{inner}</GradientView>
      ) : (
        <View style={[cardStyles.btnFill, variant === 'light' ? cardStyles.btnLight : cardStyles.btnDark]}>{inner}</View>
      )}
    </Pressable>
  );
}

function BookingCard({
  booking,
  onPress,
  onRebook,
  onCancel,
  onReschedule,
  rebooking,
}: {
  booking: BookingDetailDto;
  onPress: () => void;
  onRebook: () => void;
  onCancel: () => void;
  onReschedule: () => void;
  rebooking: boolean;
}) {
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  // Part 5 (show arrival time after booking): converted through the salon's own timezone, never
  // the device's — a customer booking a shop outside their own city/timezone must never be shown
  // a silently-wrong arrival time.
  const arrival = formatBookingArrivalTime(booking.slotStart, booking.salonTimezone, dateLocaleFor(language));
  const shopTel = telHrefFor(booking.shopPhone);
  const actionable = CANCELLABLE_STATUSES.has(booking.status) && isCustomerBookingActionable(booking);
  const tone = STATUS_TONE[booking.status] ?? STATUS_TONE.DEFAULT;
  return (
    <Pressable style={cardStyles.card} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${booking.serviceName}, ${booking.salonName}`}>
      <View style={cardStyles.topRow}>
        {/* Owner (6 Dec): the shop's own cover photo; the salon illustration only when it has none. */}
        <View style={cardStyles.thumb}>
          {booking.salonCoverPhotoUrl ? (
            <Image source={{ uri: booking.salonCoverPhotoUrl }} style={cardStyles.thumbPhoto} resizeMode="cover" accessibilityIgnoresInvertColors testID="booking-cover-photo" />
          ) : (
            <Image source={DASHBOARD_ART.salon} style={cardStyles.thumbArt} resizeMode="contain" />
          )}
        </View>
        <View style={cardStyles.titleCol}>
          <Text style={cardStyles.title} numberOfLines={2}>{booking.serviceName}</Text>
          <View style={cardStyles.salonRow}>
            <Image source={ACTION_ICON.pin} style={cardStyles.inlineIcon} resizeMode="contain" />
            <Text style={cardStyles.salon} numberOfLines={1}>{booking.salonName}</Text>
          </View>
        </View>
        <View style={[cardStyles.status, { borderColor: tone.fg, backgroundColor: tone.bg }]}>
          <Text style={[cardStyles.statusText, { color: tone.fg }]}>{statusLabel(t, booking.status)}</Text>
        </View>
      </View>

      <View style={cardStyles.infoRow}>
        <View style={cardStyles.infoCol}>
          <Text style={cardStyles.when}>
            {arrival.date} · {arrival.time}
            {!arrival.isDeviceLocalTimezone && t.shopLocalTimeSuffix}
          </Text>
          {/* Part 5 completion (arrival guidance) — compact single-boundary form only. */}
          {booking.checkInDueBy && (
            <Text style={cardStyles.meta}>
              {t.checkInByPrefix}
              {formatZonedDateTime(booking.checkInDueBy, booking.salonTimezone, dateLocaleFor(language), {
                hour: 'numeric',
                minute: '2-digit',
              })}
            </Text>
          )}
          {booking.preferredStaffName && <Text style={cardStyles.meta}>{t.barberPrefix}{booking.preferredStaffName}</Text>}
          {booking.selectedStyleName && <Text style={cardStyles.meta}>{t.styleLabelPrefix}{booking.selectedStyleName}</Text>}
          {booking.cancellationChargeAmount !== null && booking.cancellationChargeAmount > 0 && (
            <Text style={cardStyles.warn}>{t.cancellationChargePrefix}{formatMoney(booking.cancellationChargeAmount, booking.currency)}</Text>
          )}
        </View>
        <Text style={cardStyles.price}>{formatMoney(booking.servicePrice, booking.currency)}</Text>
      </View>

      <View style={cardStyles.btnGrid}>
        <CardButton title={t.getDirections} icon="pin" variant="light" onPress={() => void openDirections(booking)} />
        {shopTel ? (
          <CardButton title={hi ? hiText('दुकान को कॉल') : 'Call Shop'} icon="phone" variant="pink" onPress={() => void Linking.openURL(shopTel).catch(() => undefined)} />
        ) : null}
        <CardButton title={hi ? hiText('नई बुकिंग') : 'New Booking'} icon="repeat" variant="sunset" onPress={onRebook} loading={rebooking} />
        {actionable ? (
          <>
            <CardButton title={hi ? hiText('बुकिंग रद्द करें') : 'Cancel Booking'} icon="cancel" variant="dark" onPress={onCancel} />
            <CardButton title={t.rescheduleAction} icon="calendar" variant="purple" onPress={onReschedule} />
          </>
        ) : null}
      </View>

      <View style={cardStyles.footer}>
        <Text style={cardStyles.footerText}>{t.viewDetailsAction}</Text>
        <Text style={cardStyles.footerText}>›</Text>
      </View>
    </Pressable>
  );
}

const CANCELLABLE_STATUSES = new Set(['CONFIRMED', 'PENDING_PAYMENT']);
const STATUS_TONE: Record<string, { fg: string; bg: string }> = {
  CONFIRMED: { fg: '#72d59a', bg: 'rgba(114,213,154,0.12)' },
  PENDING_PAYMENT: { fg: '#ffc368', bg: 'rgba(255,195,104,0.12)' },
  CANCELLED: { fg: 'rgba(255,255,255,0.6)', bg: 'rgba(255,255,255,0.06)' },
  COMPLETED: { fg: '#c9b4ff', bg: 'rgba(139,61,255,0.16)' },
  DEFAULT: { fg: '#ffffff', bg: 'rgba(255,255,255,0.08)' },
};

// The booking card keeps its premium dark palette in every theme (like the dashboard panels).
const cardStyles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,46,147,0.45)',
    backgroundColor: '#1a0b2e',
    padding: 14,
    marginBottom: space[3],
    shadowColor: '#ff2e93',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  thumb: { width: 64, height: 64, borderRadius: 14, overflow: 'hidden', backgroundColor: '#2a1450', borderWidth: 1, borderColor: 'rgba(139,61,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  thumbPhoto: { width: '100%', height: '100%' },
  thumbArt: { width: 58, height: 58 },
  titleCol: { flex: 1 },
  title: { fontFamily: font.displaySemiBold, fontSize: 17, lineHeight: 22, color: '#ffffff' },
  salonRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  inlineIcon: { width: 14, height: 14 },
  salon: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: 13, color: 'rgba(255,255,255,0.85)' },
  status: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontFamily: font.bodyBold, fontSize: 10, letterSpacing: 0.6, textTransform: 'uppercase' },
  infoRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 10 },
  infoCol: { flex: 1 },
  when: { fontFamily: font.bodySemiBold, fontSize: 14, color: '#ffffff' },
  meta: { fontFamily: font.bodyRegular, fontSize: 13, color: 'rgba(236,225,255,0.75)', marginTop: 2 },
  warn: { fontFamily: font.bodyMedium, fontSize: 12, color: '#ff8b9a', marginTop: 2 },
  price: { fontFamily: font.displaySemiBold, fontSize: 22, color: '#f6c453' },
  btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  btn: { flexGrow: 1, flexBasis: '46%', borderRadius: 999, overflow: 'hidden' },
  btnFill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 999 },
  btnLight: { backgroundColor: '#ffffff' },
  btnDark: { backgroundColor: '#0d0612', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  btnIcon: { width: 18, height: 18 },
  btnText: { flexShrink: 1, fontFamily: font.bodyBold, fontSize: 13, color: '#ffffff' },
  btnTextDark: { color: '#1b0f2e' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 4, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' },
  footerText: { fontFamily: font.bodySemiBold, fontSize: 13, color: 'rgba(255,255,255,0.7)' },
});

export default function MyBookingsScreen({ navigation }: Props) {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const { rebook, rebookingId, rebookError } = useRebook();
  const [view, setView] = useState<HistoryView>('bookings');
  const [visits, setVisits] = useState<CustomerQueueHistoryItemDto[]>([]);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [visitsError, setVisitsError] = useState<string | null>(null);
  const [bookings, setBookings] = useState<BookingDetailDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((isRefresh: boolean) => {
    isRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    return loadPage()
      .then((result) => {
        setBookings(result.items);
        setNextCursor(result.nextCursor);
      })
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : t.couldNotLoadBookings))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, []);

  const loadVisits = useCallback((isRefresh: boolean) => {
    isRefresh ? setRefreshing(true) : setVisitsLoading(true);
    setVisitsError(null);
    return apiFetch<CustomerQueueHistoryItemDto[]>(`${QUEUE_ENTRIES_PATH}/${QUEUE_ENTRIES_HISTORY_PATH}?limit=50`)
      .then((items) => setVisits(Array.isArray(items) ? items : []))
      .catch((err: unknown) =>
        setVisitsError(err instanceof ApiError ? err.message : hi ? hiText('Live Queue इतिहास लोड नहीं हो सका।') : 'Could not load your Live Queue history.'),
      )
      .finally(() => {
        setVisitsLoading(false);
        setRefreshing(false);
      });
  }, [hi]);

  useFocusEffect(
    useCallback(() => {
      if (view === 'queue') void loadVisits(false);
      else void load(false);
    }, [load, loadVisits, view]),
  );

  async function handleLoadMore() {
    if (!nextCursor) return;
    const result = await loadPage(nextCursor);
    setBookings((prev) => [...prev, ...result.items]);
    setNextCursor(result.nextCursor);
  }

  return (
    <Screen scroll={false} contentStyle={styles.screenContent}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <SectionHeader eyebrow={t.tabBookings} title={t.myBookingsTitle} />
        </View>
        <Image source={DASHBOARD_ART.salon} style={styles.headerArt} resizeMode="contain" accessibilityElementsHidden importantForAccessibility="no" />
      </View>
      <View style={styles.segment} accessibilityRole="tablist">
        {(['bookings', 'queue'] as const).map((option) => (
          <Pressable
            key={option}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === option }}
            onPress={() => setView(option)}
            style={[styles.segmentItem, view === option && styles.segmentItemActive]}
            testID={`history-tab-${option}`}
          >
            {view === option ? (
              <GradientView colors={['#ff2e93', '#ff7a45']} style={styles.segmentFill}>
                <Text style={[styles.segmentText, styles.segmentTextActive]}>
                  {option === 'bookings' ? (hi ? hiText('बुकिंग') : 'Bookings') : 'Live Queue'}
                </Text>
                <Icon3D art={option === 'bookings' ? DASHBOARD_ART.calendar : DASHBOARD_ART.live} tone="pink" size={30} />
              </GradientView>
            ) : (
              <View style={styles.segmentFill}>
                <Text style={styles.segmentText}>{option === 'bookings' ? (hi ? hiText('बुकिंग') : 'Bookings') : 'Live Queue'}</Text>
                <Icon3D art={option === 'bookings' ? DASHBOARD_ART.calendar : DASHBOARD_ART.live} tone="purple" size={30} />
              </View>
            )}
          </Pressable>
        ))}
      </View>
      {view === 'queue' ? (
        visitsLoading ? (
          <View style={styles.skeletonStack}>
            <Skeleton style={styles.skeletonCard} />
            <Skeleton style={styles.skeletonCard} />
          </View>
        ) : visitsError ? (
          <InlineError message={visitsError} />
        ) : visits.length === 0 ? (
          <EmptyState
            title={hi ? hiText('अभी कोई Live Queue इतिहास नहीं') : 'No Live Queue visits yet'}
            message={hi ? hiText('जब आप किसी दुकान की Live Queue में जुड़ेंगे, वह यहां दिखेगा।') : 'When you join a shop’s Live Queue, it will show here.'}
          />
        ) : (
          <FlatList
            data={visits}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadVisits(true)} tintColor={color.accent} />}
            renderItem={({ item }) => <QueueVisitCard visit={item} />}
          />
        )
      ) : loading ? (
        <View style={styles.skeletonStack}>
          <Skeleton style={styles.skeletonCard} />
          <Skeleton style={styles.skeletonCard} />
        </View>
      ) : error ? (
        <InlineError message={error} />
      ) : bookings.length === 0 ? (
        <EmptyState title={t.noBookingsYetTitle} message={t.noBookingsYetHint} />
      ) : (
        <FlatList
          data={bookings}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={color.accent} />}
          ListHeaderComponent={rebookError ? <InlineError message={rebookError} /> : null}
          renderItem={({ item }) => (
            <BookingCard
              booking={item}
              onPress={() => navigation.navigate('BookingDetail', { bookingId: item.id })}
              onRebook={() => void rebook(item)}
              onCancel={() => navigation.navigate('BookingDetail', { bookingId: item.id, action: 'cancel' })}
              onReschedule={() => navigation.navigate('BookingDetail', { bookingId: item.id, action: 'reschedule' })}
              rebooking={rebookingId === item.id}
            />
          )}
          ListFooterComponent={
            nextCursor ? <Button title={t.loadMore} variant="outline" onPress={() => void handleLoadMore()} style={styles.loadMore} /> : null
          }
        />
      )}
    </Screen>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  screenContent: { padding: space[5] },
  skeletonStack: { gap: space[3] },
  skeletonCard: { height: 72, borderRadius: radius.lg },
  listContent: { paddingTop: space[2] },
  card: {
    backgroundColor: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.lg,
    padding: space[4],
    marginBottom: space[3],
  },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  cardTitle: { flex: 1, fontFamily: font.displaySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: color.ink },
  statusPill: { minHeight: 22, justifyContent: 'center', paddingVertical: 3, paddingHorizontal: space[2], borderRadius: radius.pill },
  statusPillText: { fontFamily: font.bodyBold, fontSize: 10, lineHeight: lineHeightFor(10), letterSpacing: 0.4, textTransform: 'uppercase' },
  cardSalon: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.ink, marginTop: space[2] },
  rateVisitButton: { alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: color.accent },
  rateVisitText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.accent },
  cardMeta: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: color.muted, marginTop: 2 },
  cardMetaWarn: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: color.accent, marginTop: 2 },
  quickActionsRow: { flexDirection: 'row', gap: space[2], marginTop: space[3] },
  quickActionPill: { flex: 1 },
  quickActionButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.sm,
    paddingVertical: space[2],
    alignItems: 'center',
  },
  quickActionText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: color.ink },
  detailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: space[3],
    paddingTop: space[3],
    borderTopWidth: 1,
    borderTopColor: color.border,
  },
  detailsText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: color.accent },
  chevron: { fontFamily: font.bodyBold, fontSize: fontSize.base, color: color.accent, marginLeft: 4 },
  loadMore: { marginTop: space[2] },
  segment: { flexDirection: 'row', gap: space[2], marginBottom: space[3] },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  headerText: { flex: 1 },
  headerArt: { width: 96, height: 96 },
  segmentItem: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(139,61,255,0.5)',
    backgroundColor: '#1a0b2e',
    overflow: 'hidden',
  },
  segmentItemActive: { borderColor: '#ff2e93' },
  segmentFill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], minHeight: 46, paddingHorizontal: space[3], borderRadius: 16 },
  segmentText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: 'rgba(255,255,255,0.8)' },
  segmentTextActive: { color: '#ffffff' },
});
