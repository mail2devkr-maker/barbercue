import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import {
  BOOKING_PATHS,
  CREDITS_PATHS,
  DISCOVERY_PATHS,
  SALON_BOOKING_INFO_PATHS,
  bestVisitOffer,
  visitOffersAt,
  computeMaxRedeemableCredits,
  formatBookingArrivalTime,
  formatMoney,
  formatZonedDateTime,
  summarizeServiceNames,
} from '@barbercue/shared';
import type {
  BookingDetailDto,
  BookingPaymentInfoDto,
  CancellationPolicyDto,
  CustomerCreditBalanceDto,
  UiStrings,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../lib/api';
import { dateLocaleFor } from '../lib/date-locale';
import { newIdempotencyKey } from '../lib/idempotency';
import { useAuth } from '../lib/auth-context';
import { useLanguage } from '../lib/language-context';
import { stashPendingGuestIntent } from '../lib/guest-booking-handoff';
import { GoogleSignInGate } from '../components/auth/GoogleSignInGate';
import { BookingUpiAction } from '../components/booking/BookingUpiAction';
import { color, font, fontSize, lineHeightFor, radius, space } from '../lib/theme';
import { Screen, SectionHeader, Card, Button, InlineError } from '../components/ui';
import { isCreditsEnabled } from '../lib/feature-flags';
import { includeOfferInBooking } from '../lib/customer-commerce';
import type { SearchStackParamList, TabParamList } from '../navigation/types';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';

// FastQue Credits / Wallet V1: steps by a flat ₹5 — fine-grained enough to reach any cap value
// (all multiples of 10, per computeMaxRedeemableCredits) without a control cluttered by 1-unit
// taps. No slider dependency exists in this app, so a stepper (−/+) is the RN-native equivalent of
// web's <input type="range">.
const CREDITS_STEP = 5;

type Props = CompositeScreenProps<
  NativeStackScreenProps<SearchStackParamList, 'ConfirmBooking'>,
  BottomTabScreenProps<TabParamList>
>;

// Part O (Customer Dues + Cancellation Policy mission) — same formatting rule as apps/web's
// BookingFlow.tsx: only the real effective window, never a hard-coded "1 hour".
function formatFreeCancellationWindow(minutes: number, t: UiStrings): string {
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? t.hoursSingular : t.hoursPlural}`;
  }
  return `${minutes} ${t.minutesSuffix}`;
}

export default function ConfirmBookingScreen({ route, navigation }: Props) {
  const styles = useThemedStyles(makeStyles);
  const {
    salonId,
    salonName,
    services,
    salonTimezone,
    preferredStaffId,
    preferredStaffName,
    slotStart,
    slotEnd,
    selectedStyleName,
    offerId: chosenOfferId,
    offerTitle: chosenOfferTitle,
    visitOffers,
    currency = null,
    countryCode,
    onlineBookingDiscountPercent = 0,
  } = route.params;
  // Multi-service booking core mission — this summary is a display-only preview; the server
  // independently re-derives combined duration/price from serviceIds alone (BookingsService.create
  // never trusts a client-sent total), same convention SelectedServiceParam's own doc comment
  // states for every step upstream of this screen.
  const combinedServiceName = summarizeServiceNames(services.map((s) => s.name));
  const combinedDurationMinutes = services.reduce((sum, s) => sum + s.durationMinutes, 0);
  const combinedPrice = services.reduce((sum, s) => sum + s.price, 0);
  // The offer sent with the booking: the one the customer opened, else the shop offer that saves most on
  // these services at this time (only when it beats the website discount it replaces). FastQue revalidates it.
  const [offerDropped, setOfferDropped] = useState(false);
  const [offerRefused, setOfferRefused] = useState(false);
  const bestOffer = chosenOfferId ? null : bestVisitOffer(visitOffersAt(visitOffers, slotStart, salonTimezone), services);
  const websiteSaving = Math.round(combinedPrice * onlineBookingDiscountPercent) / 100;
  const autoOffer = bestOffer && bestOffer.saving > websiteSaving ? bestOffer : null;
  const offerId = offerDropped ? undefined : (chosenOfferId ?? autoOffer?.offer.id);
  const offerTitle = offerDropped ? undefined : (chosenOfferId ? chosenOfferTitle : autoOffer?.offer.title);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingDetailDto | null>(null);
  const [cancellationPolicy, setCancellationPolicy] = useState<CancellationPolicyDto | null>(null);
  const [paymentInfo, setPaymentInfo] = useState<BookingPaymentInfoDto | null>(null);
  const [paymentInfoError, setPaymentInfoError] = useState(false);
  const { t, language } = useLanguage();
  const { status } = useAuth();

  // FastQue Credits / Wallet V1 — only fetched once signed in; an anonymous guest has no wallet.
  // maxRedeemable is a pure client-side preview (packages/shared's computeMaxRedeemableCredits,
  // the same formula the server independently re-derives and enforces) — never trusted as
  // authoritative; the server always recomputes it from its own price and clamps to the live
  // balance regardless of what this screen sends.
  const [creditsBalance, setCreditsBalance] = useState<number | null>(null);
  const [creditsToRedeem, setCreditsToRedeem] = useState(0);
  const maxRedeemable = Math.min(creditsBalance ?? 0, computeMaxRedeemableCredits(combinedPrice));

  useEffect(() => {
    let cancelled = false;
    apiFetch<CancellationPolicyDto>(
      `${DISCOVERY_PATHS.salons}/${salonId}/booking/${SALON_BOOKING_INFO_PATHS.cancellationPolicy}`,
    )
      .then((policy) => {
        if (!cancelled) setCancellationPolicy(policy);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [salonId]);

  useEffect(() => {
    let cancelled = false;
    setPaymentInfoError(false);
    apiFetch<BookingPaymentInfoDto>(`${DISCOVERY_PATHS.salons}/${salonId}/booking/${SALON_BOOKING_INFO_PATHS.paymentInfo}`)
      .then((info) => { if (!cancelled) setPaymentInfo(info); })
      .catch(() => { if (!cancelled) setPaymentInfoError(true); });
    return () => { cancelled = true; };
  }, [salonId]);

  // Google Play release gate (see lib/feature-flags.ts) — the redemption Card below is hidden
  // entirely when disabled, so skip the balance fetch too rather than load a number nothing shows.
  useEffect(() => {
    if (status !== 'authenticated' || !isCreditsEnabled()) return;
    let cancelled = false;
    apiFetch<CustomerCreditBalanceDto>(`${CREDITS_PATHS.credits}/${CREDITS_PATHS.balance}`)
      .then((result) => {
        if (!cancelled) setCreditsBalance(result.balance);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status]);

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      const result = await apiFetch<BookingDetailDto>(BOOKING_PATHS.bookings, {
        method: 'POST',
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: JSON.stringify(includeOfferInBooking({
          salonId,
          serviceIds: services.map((s) => s.id),
          slotStart,
          ...(preferredStaffId ? { preferredStaffId } : {}),
          ...(selectedStyleName ? { selectedStyleName } : {}),
          ...(creditsToRedeem > 0 ? { creditsToRedeem } : {}),
        }, offerId)),
      });
      setBooking(result);
      setCreditsToRedeem(0);
      // Redemption never fails/rejects — the server always clamps to whatever is actually
      // redeemable (see BookingsService.create) — so re-fetch the real balance rather than
      // locally subtracting: result.creditsRedeemedAmount is the server's actual applied amount,
      // which may be less than what this screen requested.
      if (creditsToRedeem > 0) {
        apiFetch<CustomerCreditBalanceDto>(`${CREDITS_PATHS.credits}/${CREDITS_PATHS.balance}`)
          .then((r) => setCreditsBalance(r.balance))
          .catch(() => undefined);
      }
    } catch (err) {
      if (offerId && err instanceof ApiError && err.code.startsWith('OFFER_')) setOfferRefused(true);
      setError(err instanceof ApiError ? err.message : t.couldNotCreateBooking);
    } finally {
      setSubmitting(false);
    }
  }

  if (booking) {
    return (
      <Screen contentStyle={styles.centeredContent}>
        <SectionHeader eyebrow={t.confirmedEyebrow} title={t.bookingConfirmedTitle} />
        <Card style={styles.card}>
          {offerTitle && <Text style={styles.line}>Offer selected: {offerTitle}</Text>}
          <Text style={styles.line}>
            {booking.serviceName}{t.atConnector}{booking.salonName}
          </Text>
          {/* Multi-service booking core mission — booking detail/history must never display only
              the first service; when more than one was selected, show each one's own name/duration
              /price alongside the combined summary line above. */}
          {booking.services.length > 1 && (
            <View style={styles.serviceBreakdown}>
              {booking.services.map((s) => (
                <Text key={s.serviceId} style={styles.serviceBreakdownLine}>
                  {s.name} · {s.durationMinutes} {t.minutesAbbrev} · {formatMoney(s.price, currency, countryCode)}
                </Text>
              ))}
            </View>
          )}
          {(() => {
            // Part 5 (show arrival time after booking): converted through the salon's own
            // timezone, never the device's — a customer booking a shop outside their own
            // city/timezone must never be shown a silently-wrong arrival time.
            const arrival = formatBookingArrivalTime(
              booking.slotStart,
              booking.salonTimezone,
              dateLocaleFor(language),
            );
            return (
              <>
                <Text style={styles.line}>
                  {t.appointmentTimePrefix}{arrival.date}, {arrival.time}
                  {!arrival.isDeviceLocalTimezone && t.shopLocalTimeSuffix}
                </Text>
                {/* Part 5 completion (arrival guidance) — derived server-side from the booking's
                    own checkInOpensAt/checkInDueBy snapshot; both null means no guidance applies
                    (cancelled/completed/already checked in/no policy snapshot recorded). */}
                {booking.checkInOpensAt && booking.checkInDueBy && (
                  <Text style={styles.line}>
                    {t.checkInBetweenPrefix}
                    {formatZonedDateTime(booking.checkInOpensAt, booking.salonTimezone, dateLocaleFor(language), {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                    {' – '}
                    {formatZonedDateTime(booking.checkInDueBy, booking.salonTimezone, dateLocaleFor(language), {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Text>
                )}
              </>
            );
          })()}
          {!paymentInfo?.onlinePaymentAvailable && <Text style={styles.line}>{t.payableAmountLabel}: {formatMoney(booking.payableAmount, currency, countryCode)}</Text>}
          {booking.selectedStyleName && <Text style={styles.line}>{t.styleLabelPrefix}{booking.selectedStyleName}</Text>}
          {paymentInfo?.onlinePaymentAvailable && (
            <View style={styles.paymentBox}>
              <Text style={styles.paymentTitle}>Pay Online with UPI</Text>
              <Text style={styles.line}>Amount payable: {formatMoney(booking.payableAmount, currency, countryCode)}</Text>
              <BookingUpiAction booking={booking} paymentInfo={paymentInfo} />
              {paymentInfo.paymentQrImageUrl && <Image source={{ uri: paymentInfo.paymentQrImageUrl }} style={styles.paymentQr} resizeMode="contain" />}
              <Text style={styles.hint}>Scan this shop QR with your UPI app. FastQue does not automatically mark the payment as paid just because the QR was opened or scanned.</Text>
            </View>
          )}
          {/* Google Play release gate (see lib/feature-flags.ts) — redemption can't be requested
              in this build (the Card below is hidden), so this can't legitimately be non-zero;
              the flag check is defense in depth against showing it regardless. */}
          {isCreditsEnabled() && booking.creditsRedeemedAmount !== null && booking.creditsRedeemedAmount > 0 && (
            <Text style={styles.line}>
              {t.creditsRedeemedLabel}: {formatMoney(booking.creditsRedeemedAmount, currency, countryCode)} · {t.payableAmountLabel}:{' '}
              {formatMoney(booking.payableAmount, currency, countryCode)}
            </Text>
          )}
          <Text style={styles.status}>{t.statusLabelPrefix}{booking.status}</Text>
        </Card>
        <Button
          title={t.bookAgainAction}
          onPress={() => {
            // ConfirmBookingScreen's route params carry no countryCode/citySlug/salonSlug, so there
            // is no direct route back to this same salon's profile — the search root is the
            // reachable, always-valid reset target. Local state is reset too (rather than relying
            // solely on popToTop unmounting this instance) since this screen can in principle be
            // revisited without a full remount depending on navigator config.
            setBooking(null);
            setError(null);
            setCreditsToRedeem(0);
            navigation.popToTop();
            navigation.navigate('SearchTab', { screen: 'SalonSearch' });
          }}
          style={styles.actionButton}
        />
        <Button
          title={t.viewMyBookings}
          onPress={() => {
            // Leave this stack clean for next time (pop back to the salon search root) before
            // jumping to the Bookings tab — otherwise returning to Search later would land back
            // on this now-stale confirmation screen.
            navigation.popToTop();
            navigation.navigate('BookingsTab', { screen: 'MyBookings' });
          }}
          style={styles.actionButton}
        />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.centeredContent}>
      <SectionHeader eyebrow={t.bookingTitle} title={t.confirmBookingTitle} />
      <Card style={styles.card}>
        <Text style={styles.line}>
          {combinedServiceName}{t.atConnector}{salonName}
        </Text>
        {services.length > 1 && (
          <View style={styles.serviceBreakdown}>
            {services.map((s) => (
              <Text key={s.id} style={styles.serviceBreakdownLine}>
                {s.name} · {s.durationMinutes} {t.minutesAbbrev} · {formatMoney(s.price, currency, countryCode)}
              </Text>
            ))}
          </View>
        )}
        <Text style={styles.line}>
          {combinedDurationMinutes} {t.minutesAbbrev} · {formatMoney(combinedPrice, currency, countryCode)}
        </Text>
        {(() => {
          // Pre-confirmation timezone fix — the exact same formatter/zone the confirmed-booking
          // view below uses (formatBookingArrivalTime + booking.salonTimezone), so this summary
          // can never show a different-looking time than what appears the instant after the
          // customer actually confirms.
          const arrival = formatBookingArrivalTime(slotStart, salonTimezone, dateLocaleFor(language));
          const endTime = formatZonedDateTime(slotEnd, salonTimezone, dateLocaleFor(language), {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <Text style={styles.line}>
              {arrival.date}, {arrival.time} – {endTime}
              {!arrival.isDeviceLocalTimezone && t.shopLocalTimeSuffix}
            </Text>
          );
        })()}
        {preferredStaffName && <Text style={styles.line}>{t.preferredBarberPrefix}{preferredStaffName}</Text>}
        {selectedStyleName && <Text style={styles.line}>{t.styleLabelPrefix}{selectedStyleName}</Text>}
        {offerTitle && (
          <Text style={styles.policyLine}>
            Offer selected: {offerTitle}.
            {autoOffer && !chosenOfferId
              ? ` ${formatMoney(combinedPrice, currency, countryCode)} → ${formatMoney(combinedPrice - autoOffer.saving, currency, countryCode)}.`
              : ''}
            {' '}Eligibility and final price are confirmed by FastQue when you book.
          </Text>
        )}
        {cancellationPolicy && (
          <Text style={styles.policyLine}>
            {t.freeCancellationUpTo}{formatFreeCancellationWindow(cancellationPolicy.effectiveFreeCancellationWindowMinutes, t)}{t.beforeYourAppointment}
          </Text>
        )}
      </Card>
      {/* Google Play release gate (see lib/feature-flags.ts) — explicit, not just relying on
          maxRedeemable staying 0 because the balance fetch above was skipped. */}
      {isCreditsEnabled() && status === 'authenticated' && maxRedeemable > 0 && (
        <Card style={styles.card}>
          <Text style={styles.line}>{t.redeemCreditsLabel}</Text>
          <Text style={styles.line}>
            {t.walletBalanceLabel}: {formatMoney(creditsBalance ?? 0, currency, countryCode)}
          </Text>
          <Text style={styles.hint}>{t.redeemCreditsHint}</Text>
          <View style={styles.stepperRow}>
            <Pressable
              style={styles.stepperButton}
              disabled={creditsToRedeem <= 0}
              onPress={() => setCreditsToRedeem((v) => Math.max(0, v - CREDITS_STEP))}
            >
              <Text style={styles.stepperButtonText}>−</Text>
            </Pressable>
            <Text style={styles.stepperValue}>{formatMoney(creditsToRedeem, currency, countryCode)}</Text>
            <Pressable
              style={styles.stepperButton}
              disabled={creditsToRedeem >= maxRedeemable}
              onPress={() => setCreditsToRedeem((v) => Math.min(maxRedeemable, v + CREDITS_STEP))}
            >
              <Text style={styles.stepperButtonText}>+</Text>
            </Pressable>
            <Pressable
              style={styles.maxButton}
              disabled={creditsToRedeem >= maxRedeemable}
              onPress={() => setCreditsToRedeem(maxRedeemable)}
            >
              <Text style={styles.maxButtonText}>{formatMoney(maxRedeemable, currency, countryCode)}</Text>
            </Pressable>
          </View>
          {creditsToRedeem > 0 && (
            <Text style={styles.policyLine}>
              {formatMoney(creditsToRedeem, currency, countryCode)} in FastQue Credits selected. The final payable amount is confirmed by FastQue after the booking is created.
            </Text>
          )}
        </Card>
      )}
      <Card style={styles.card}>
        <Text style={styles.paymentTitle}>Payment</Text>
        <Text style={styles.line}>Pay Online with UPI</Text>
        {paymentInfo?.onlinePaymentAvailable ? (
          <Text style={styles.hint}>Online UPI payment is available. FastQue will show the shop QR and the exact server-confirmed amount after your booking is created.</Text>
        ) : paymentInfoError ? (
          <Text style={styles.hint}>Online payment information could not be loaded. You can still confirm your booking and pay at the shop.</Text>
        ) : paymentInfo ? (
          <Text style={styles.hint}>Online UPI payment is not configured for this shop. You can still confirm your booking and pay at the shop.</Text>
        ) : (
          <Text style={styles.hint}>Checking online payment options… You can still confirm your booking.</Text>
        )}
      </Card>
      {error && <InlineError message={error} />}
      {offerRefused && offerId && (
        <Button
          title="Book without this offer"
          variant="outline"
          onPress={() => { setOfferDropped(true); setOfferRefused(false); setError(null); }}
          style={styles.actionButton}
        />
      )}
      {/* The summary above (service/salon/time) already functions as the confirmation step —
          matching apps/web's BookingFlow, which also has no separate "are you sure" dialog.
          Deliberately not react-native's Alert.alert here: it renders nothing on React Native
          Web (found while verifying this screen through the web target), which would silently
          make this button do nothing. */}
      {status === 'authenticated' ? (
        <Button title={t.confirm} onPress={() => void handleConfirm()} loading={submitting} style={styles.actionButton} />
      ) : (
        // Issue 2 (mobile launch mission) — browse-first, auth-last: a guest reaches this exact
        // screen with a real slot already chosen. Signing in here (not earlier) is what makes
        // "browse before you commit to an account" genuinely true. App.tsx swaps the whole
        // navigator tree the instant auth status flips, so the in-progress params are stashed
        // first and replayed once the authenticated customer tabs exist (see
        // lib/guest-booking-handoff.ts + RootNavigator's own replay effect) — the guest taps
        // Confirm one more time there rather than losing this screen's state outright.
        <GoogleSignInGate
          label={t.signInWithGoogle}
          onBeforeSignIn={() => stashPendingGuestIntent({ kind: 'booking', params: route.params })}
        />
      )}
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  centeredContent: { justifyContent: 'center' },
  card: { marginBottom: space[4] },
  line: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.ink, marginBottom: space[1] },
  serviceBreakdown: { marginBottom: space[1] },
  serviceBreakdownLine: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginBottom: 2 },
  policyLine: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[1] },
  status: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.accent, marginTop: space[2] },
  paymentBox: { marginTop: space[3], paddingTop: space[3], borderTopWidth: 1, borderTopColor: color.border },
  paymentTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink, marginBottom: space[2] },
  paymentQr: { width: 220, height: 220, alignSelf: 'center', marginVertical: space[2] },
  paymentError: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.accent, marginTop: space[1] },
  actionButton: { marginTop: space[2] },
  hint: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.muted,
    marginBottom: space[2],
  },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  stepperButton: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonText: { fontFamily: font.bodySemiBold, fontSize: fontSize.lg, color: color.ink },
  stepperValue: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.sm,
    lineHeight: lineHeightFor(fontSize.sm),
    color: color.ink,
    minWidth: 64,
    textAlign: 'center',
  },
  maxButton: {
    marginLeft: 'auto',
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    backgroundColor: color.accentSoft,
  },
  maxButtonText: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.accent,
  },
});
