import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  BOOKING_PATHS,
  DISCOVERY_PATHS,
  SALON_BOOKING_INFO_PATHS,
  computeCancellationCharge,
  formatBookingArrivalTime,
  formatMoney,
  formatZonedDateTime,
  isCustomerBookingActionable,
  isCustomerBookingPastUnfinished,
  isBookingSlotInFuture,
  telHrefFor,
} from '@barbercue/shared';
import type {
  BookingDetailDto,
  CancelBookingResponseDto,
  CancellationPolicyDto,
  QueueEntryDetailDto,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../lib/api';
import { dateLocaleFor } from '../lib/date-locale';
import { newIdempotencyKey } from '../lib/idempotency';
import { openDirections, openWhatsappShare, salonPageUrl, shareSalon } from '../lib/booking-actions';
import { useRebook } from '../lib/use-rebook';
import { useLanguage } from '../lib/language-context';
import { QueueStatusPanel } from '../components/QueueStatusPanel';
import { RescheduleSheet } from '../components/RescheduleSheet';
import { ReviewPanel } from '../components/ReviewPanel';
import { TipEntry } from '../components/tips/TipEntry';
import { ChatWithSalonButton } from '../components/connect/ChatWithSalonButton';
import { color, font, fontSize, radius, space } from '../lib/theme';
import { Screen, SectionHeader, Card, Button, Skeleton, ErrorState, InlineError, ActionPill } from '../components/ui';
import type { BookingsStackParamList } from '../navigation/types';
import { useThemedStyles, useThemeTokens, type ThemeTokens, type LightTokens } from '../lib/theme-mode';

type Props = NativeStackScreenProps<BookingsStackParamList, 'BookingDetail'>;

const CANCELLABLE_STATUSES = new Set(['CONFIRMED', 'PENDING_PAYMENT']);
// Mirrors the backend's EARLY_CHECKIN_WINDOW_MINUTES (queue.service.ts) — a UI convenience only;
// the backend remains authoritative and re-validates on the actual check-in request.
const EARLY_CHECKIN_WINDOW_MINUTES = 15;

function canCheckIn(booking: BookingDetailDto): boolean {
  if (booking.status !== 'CONFIRMED') return false;
  const minutesUntilSlot = (new Date(booking.slotStart).getTime() - Date.now()) / 60_000;
  return isBookingSlotInFuture(booking.slotStart) && minutesUntilSlot <= EARLY_CHECKIN_WINDOW_MINUTES;
}

function statusColor(color: LightTokens, status: string): string {
  if (status === 'CONFIRMED') return color.success;
  if (status === 'PENDING_PAYMENT') return color.gold;
  if (status === 'CANCELLED') return color.muted;
  return color.ink;
}

export default function BookingDetailScreen({ route }: Props) {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { bookingId, action } = route.params;
  const { t, language } = useLanguage();
  const { rebook, rebookingId, rebookError } = useRebook();
  const [booking, setBooking] = useState<BookingDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  // Present only when the shop chose to publish its number (same rule as the website).
  const shopTel = telHrefFor(booking?.shopPhone);
  const [actionError, setActionError] = useState<string | null>(null);

  // Cancel confirmation is inline state, not react-native's Alert.alert: Alert.alert renders
  // nothing on React Native Web (found while verifying this screen through the web target,
  // apps/mobile's standard verification path — see AGENTS.md), which would silently make
  // "Cancel booking" do nothing there. This mirrors apps/web's CancelBookingDialog instead: an
  // in-screen panel, portable across native and web.
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Once checked in, a booking can never be checked in again (the backend keys ALREADY_CHECKED_IN
  // off the booking, not the entry's current status) — so this never reverts to the button, even
  // after the resulting QueueEntry reaches a terminal state.
  const [queueEntry, setQueueEntry] = useState<QueueEntryDetailDto | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  function loadBooking() {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch<BookingDetailDto>(`${BOOKING_PATHS.bookings}/${bookingId}`)
      .then((result) => {
        if (!cancelled) setBooking(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : t.couldNotLoadBooking);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }

  useEffect(() => {
    return loadBooking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId]);

  // Opened from a My bookings card's Cancel / Reschedule button: start that flow once, as soon as
  // the booking has loaded (the same confirmation steps as tapping it here — nothing is skipped).
  const actionHandled = useRef(false);
  useEffect(() => {
    if (!action || actionHandled.current || !booking) return;
    actionHandled.current = true;
    if (!CANCELLABLE_STATUSES.has(booking.status) || !isCustomerBookingActionable(booking)) return;
    if (action === 'reschedule') setRescheduling(true);
    else void startCancelFlow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, booking]);

  // Issue 4 (mobile stabilization mission) — a silent refetch (no full-screen skeleton) for pull-
  // to-refresh, reusing the same GET as loadBooking() rather than a second fetch implementation.
  async function handleRefresh() {
    setRefreshing(true);
    try {
      const result = await apiFetch<BookingDetailDto>(`${BOOKING_PATHS.bookings}/${bookingId}`);
      setBooking(result);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotLoadBooking);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleShare() {
    if (!booking) return;
    setActionError(null);
    try {
      await shareSalon(booking, t);
    } catch {
      setActionError(t.couldNotShare);
    }
  }

  async function startCancelFlow() {
    if (!booking || !isCustomerBookingActionable(booking)) return;
    setConfirming(true);
    setPreviewLoading(true);
    setError(null);
    try {
      const policy = await apiFetch<CancellationPolicyDto>(
        `${DISCOVERY_PATHS.salons}/${booking.salonId}/booking/${SALON_BOOKING_INFO_PATHS.cancellationPolicy}`,
      );
      const minutesUntilSlot = (new Date(booking.slotStart).getTime() - Date.now()) / 60_000;
      setPreview(computeCancellationCharge(policy, booking.discountedServicePrice ?? booking.servicePrice, minutesUntilSlot, false));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotLoadCancellationPolicy);
      setConfirming(false);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function confirmCancel() {
    if (!booking || !isCustomerBookingActionable(booking)) {
      setConfirming(false);
      return;
    }
    setCancelling(true);
    try {
      const result = await apiFetch<CancelBookingResponseDto>(
        `${BOOKING_PATHS.bookings}/${booking.id}/${BOOKING_PATHS.cancel}`,
        { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() } },
      );
      setBooking(result.booking);
      setConfirming(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotCancelBooking);
    } finally {
      setCancelling(false);
    }
  }

  async function handleCheckIn() {
    if (!booking) return;
    setCheckingIn(true);
    setError(null);
    try {
      const created = await apiFetch<QueueEntryDetailDto>(
        `${BOOKING_PATHS.bookings}/${booking.id}/${BOOKING_PATHS.checkIn}`,
        { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() } },
      );
      setQueueEntry(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotCheckIn);
    } finally {
      setCheckingIn(false);
    }
  }

  if (loading) {
    return (
      <Screen>
        <Skeleton style={styles.heroSkeleton} />
        <Skeleton style={styles.lineSkeleton} />
      </Screen>
    );
  }
  if (error && !booking) {
    return (
      <Screen scroll={false}>
        <ErrorState message={error} onRetry={loadBooking} />
      </Screen>
    );
  }
  if (!booking) return null;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void handleRefresh()}>
      <SectionHeader eyebrow={t.bookingTitle} title={booking.serviceName} subtitle={booking.salonName} />

      <Card style={styles.card}>
        {isCustomerBookingPastUnfinished(booking) ? (
          <Text style={[styles.status, { color: color.muted }]}>{t.statusLabelPrefix}{t.bookingPastNotCompleted}</Text>
        ) : (
          <Text style={[styles.status, { color: statusColor(color, booking.status) }]}>{t.statusLabelPrefix}{booking.status}</Text>
        )}
        {/* Part 5 (show arrival time after booking): converted through the salon's own timezone,
            never the device's — a customer booking a shop outside their own city/timezone must
            never be shown a silently-wrong arrival time. */}
        <Text style={styles.line}>
          {t.appointmentTimePrefix}
          {formatZonedDateTime(booking.slotStart, booking.salonTimezone, dateLocaleFor(language), {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </Text>
        <Text style={styles.line}>
          {formatZonedDateTime(booking.slotStart, booking.salonTimezone, dateLocaleFor(language), {
            hour: '2-digit',
            minute: '2-digit',
          })} –{' '}
          {formatZonedDateTime(booking.slotEnd, booking.salonTimezone, dateLocaleFor(language), {
            hour: '2-digit',
            minute: '2-digit',
          })}
          {` (${booking.serviceDurationMinutes} ${t.minutesAbbrev})`}
          {!formatBookingArrivalTime(booking.slotStart, booking.salonTimezone).isDeviceLocalTimezone &&
            t.shopLocalTimeSuffix}
        </Text>
        {/* Part 5 completion (arrival guidance) — derived server-side from the booking's own
            checkInOpensAt/checkInDueBy snapshot; both null means no guidance applies
            (cancelled/completed/already checked in/no policy snapshot recorded). */}
        {booking.checkInOpensAt && booking.checkInDueBy && (
          <Text style={styles.line}>
            {t.checkInBetweenPrefix}
            {formatZonedDateTime(booking.checkInOpensAt, booking.salonTimezone, dateLocaleFor(language), {
              hour: '2-digit',
              minute: '2-digit',
            })} –{' '}
            {formatZonedDateTime(booking.checkInDueBy, booking.salonTimezone, dateLocaleFor(language), {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Text>
        )}
        {/* Multi-service booking core mission — booking detail must never display only the first
            service; when more than one was selected, show each one's own name/duration/price
            alongside the combined totals already shown above/below. */}
        {booking.services.length > 1 && (
          <View style={styles.serviceBreakdown}>
            {booking.services.map((s) => (
              <Text key={s.serviceId} style={styles.serviceBreakdownLine}>
                {s.name} · {s.durationMinutes} {t.minutesAbbrev} · {formatMoney(s.price, booking.currency)}
              </Text>
            ))}
          </View>
        )}
        {(booking.onlineBookingDiscountPercent ?? 0) > 0 ? (
          <>
            <Text style={styles.line}>
              {formatMoney(booking.servicePrice, booking.currency)} →{' '}
              {formatMoney(
                booking.discountedServicePrice ??
                  Math.max(0, booking.servicePrice - (booking.onlineBookingDiscountAmount ?? 0)),
                booking.currency,
              )}
            </Text>
            <Text style={styles.line}>{booking.onlineBookingDiscountPercent}% FastQue booking offer applied</Text>
          </>
        ) : (
          <Text style={styles.line}>{formatMoney(booking.servicePrice, booking.currency)}</Text>
        )}
        {booking.preferredStaffName && <Text style={styles.line}>{t.preferredBarberPrefix}{booking.preferredStaffName}</Text>}
        {booking.selectedStyleName && <Text style={styles.line}>{t.styleLabelPrefix}{booking.selectedStyleName}</Text>}
        {booking.prepaymentRequiredAmount !== null && booking.prepaymentRequiredAmount > 0 && (
          <Text style={styles.line}>{t.prepaymentRequiredPrefix}{formatMoney(booking.prepaymentRequiredAmount, booking.currency)}</Text>
        )}
        {booking.cancellationChargeAmount !== null && booking.cancellationChargeAmount > 0 && (
          <Text style={styles.line}>{t.cancellationChargePrefix}{formatMoney(booking.cancellationChargeAmount, booking.currency)}</Text>
        )}
        <Text style={styles.bookingId}>{t.bookingIdPrefix}{booking.id.slice(0, 8).toUpperCase()}</Text>
      </Card>

      <View style={styles.linkRow}>
        <ActionPill kind="directions" title={t.getDirections} onPress={() => void openDirections(booking)} style={styles.linkButton} />
        {shopTel ? (
          <ActionPill kind="call" title="Call shop" onPress={() => void Linking.openURL(shopTel).catch(() => undefined)} style={styles.linkButton} />
        ) : (
          <ActionPill kind="share" title={t.shareAction} onPress={() => void handleShare()} style={styles.linkButton} />
        )}
      </View>
      <View style={styles.linkRow}>
        <ActionPill
          kind="whatsapp"
          title={t.shareOnWhatsApp}
          onPress={() => void openWhatsappShare(`Check out ${booking.salonName} on FastQue: ${salonPageUrl(booking)}`)}
          style={styles.linkButton}
        />
        <ActionPill
          kind="rebook"
          title={t.bookAgainAction}
          onPress={() => void rebook(booking)}
          loading={rebookingId === booking.id}
          style={styles.linkButton}
        />
      </View>
      {shopTel && (
        <View style={styles.linkRow}>
          <ActionPill kind="share" title={t.shareAction} onPress={() => void handleShare()} style={styles.linkButton} />
        </View>
      )}

      <View style={styles.chatRow}><ChatWithSalonButton target={{ bookingId: booking.id }} /></View>

      {error && <InlineError message={error} />}
      {actionError && <InlineError message={actionError} />}
      {rebookError && <InlineError message={rebookError} />}

      {CANCELLABLE_STATUSES.has(booking.status) && isCustomerBookingActionable(booking) && !confirming && (
        <View style={styles.linkRow}>
          <ActionPill kind="cancel" title={t.cancelBookingAction} onPress={() => void startCancelFlow()} style={styles.linkButton} />
          <ActionPill
            kind="reschedule"
            title={rescheduling ? t.hideRescheduleAction : t.rescheduleAction}
            onPress={() => setRescheduling((v) => !v)}
            style={styles.linkButton}
          />
        </View>
      )}

      {rescheduling && isCustomerBookingActionable(booking) && (
        <RescheduleSheet
          booking={booking}
          onClose={() => setRescheduling(false)}
          onRescheduled={(updated) => {
            setBooking(updated);
            setRescheduling(false);
          }}
        />
      )}

      {confirming && (
        <Card style={styles.confirmBox}>
          <Text style={styles.confirmTitle}>{t.cancelBookingConfirmTitle}</Text>
          {previewLoading && <ActivityIndicator color={color.muted} style={styles.previewSpinner} />}
          {!previewLoading && preview !== null && preview > 0 && (
            <Text style={styles.line}>
              {t.cancellingWillChargePrefix}{formatMoney(preview, booking.currency)}{t.cancellingWillChargeSuffix}
            </Text>
          )}
          {!previewLoading && preview === 0 && <Text style={styles.line}>{t.noChargeFreeWindow}</Text>}
          <View style={styles.confirmRow}>
            <Button
              title={t.keepBooking}
              variant="outline"
              onPress={() => setConfirming(false)}
              disabled={cancelling}
              style={styles.confirmRowButton}
            />
            <Button
              title={t.confirmCancellationAction}
              onPress={() => void confirmCancel()}
              loading={cancelling}
              disabled={previewLoading}
              style={styles.confirmRowButton}
            />
          </View>
        </Card>
      )}

      {queueEntry ? (
        <QueueStatusPanel entry={queueEntry} onEntryChange={setQueueEntry} />
      ) : (
        canCheckIn(booking) && (
          <Button title={t.checkInAction} variant="secondary" onPress={() => void handleCheckIn()} loading={checkingIn} style={styles.actionButton} />
        )
      )}

      {booking.status === 'COMPLETED' && <TipEntry source={{ bookingId: booking.id }} />}
      <ReviewPanel
        booking={booking}
        onReviewed={(bookingId) =>
          setBooking((prev) => (prev && prev.id === bookingId ? { ...prev, hasReview: true } : prev))
        }
      />
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  heroSkeleton: { height: 90, borderRadius: radius.lg, marginBottom: space[3] },
  lineSkeleton: { height: 16, borderRadius: 6, width: '60%' },
  card: { marginBottom: space[4] },
  line: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.ink, marginBottom: space[1] },
  serviceBreakdown: { marginBottom: space[1] },
  serviceBreakdownLine: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginBottom: 2 },
  status: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, marginBottom: space[2] },
  bookingId: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[2] },
  actionButton: { marginBottom: space[3] },
  linkRow: { flexDirection: 'row', gap: space[2], marginBottom: space[3] },
  chatRow: { gap: space[2], marginBottom: space[3] },
  linkButton: { flex: 1 },
  confirmBox: { marginBottom: space[4] },
  confirmTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.base, color: color.ink, marginBottom: space[2] },
  previewSpinner: { marginVertical: space[2], alignSelf: 'flex-start' },
  confirmRow: { flexDirection: 'row', gap: space[3], marginTop: space[3] },
  confirmRowButton: { flex: 1 },
});
