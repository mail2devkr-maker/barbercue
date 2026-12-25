"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { bookingRangeFromQuery } from "../../lib/booking-range";
import {
  DASHBOARD_PATHS,
  OWNER_BOOKING_FILTERS,
  formatVoiceDateTime,
  type OwnerBookingDetailDto,
  type OwnerBookingFilter,
  type PaginatedResult,
  type SalonTimezoneResultDto,
} from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { useAssistantRefresh } from "../../lib/assistant-events";
import { getRealtimeSocket, joinSalonRoom, onReconnect } from "../../lib/realtime";
import { useAuth } from "../../lib/auth-context";
import {
  ownerVoiceAnnouncements,
  setVoiceEnabled as setSharedVoiceEnabled,
  speakOwnerVoice,
  useVoiceEnabled,
} from "../../lib/voice-preference";
import { Button } from "../ui/Button";
import { ShopBookingActions } from "../owner/ShopBookingActions";
import { VisitFeedback } from "../owner/VisitFeedback";
import { OwnerQueueVisits } from "./OwnerQueueVisits";
import { VisitChecks } from "./VisitChecks";
import { SalonLookThumb } from "../style-advisor/LookImage";
import styles from "./bookings.module.css";
import { claimOwnerAlert } from "../../lib/owner-alert-dedupe";

const PAGE_SIZE = 20;

const FILTER_LABEL: Record<OwnerBookingFilter, string> = {
  today: "Today",
  upcoming: "Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
  all: "All / History",
};

const STATUS_LABEL: Record<string, string> = {
  CONFIRMED: "Confirmed",
  PENDING_PAYMENT: "Pending payment",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No-show",
  EXPIRED: "Expired",
};

// User-facing names for how a booking was made. WALK_IN is a persisted enum value and is shown as
// the Live Queue (never as "walk-in") - see the owner-operations terminology rule.
const SOURCE_LABEL: Record<string, string> = {
  APP: "FastQue app",
  WEB: "Website",
  IN_SHOP: "In-shop appointment",
  WALK_IN: "Live Queue",
};

function statusClass(status: string): string {
  if (status === "COMPLETED") return styles.statusCompleted;
  if (status === "CANCELLED") return styles.statusCancelled;
  if (status === "NO_SHOW") return styles.statusNoShow;
  if (status === "PENDING_PAYMENT") return styles.statusPending;
  return styles.statusConfirmed;
}

function bookingsPath(salonId: string): string {
  return `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.bookings}`;
}

function formatSlot(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}


function BookingCard({ booking, isNew, onOutcome }: { booking: OwnerBookingDetailDto; isNew: boolean; onOutcome: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`${styles.card} ${isNew ? styles.cardNew : ""}`}>
      <button
        type="button"
        className={styles.cardHead}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <div>
          <span className={styles.cardTitle}>{booking.serviceName}</span>
          {isNew && <span className={styles.newBadge}>NEW</span>}
          {booking.status === "CONFIRMED" && booking.customerComingAt && <span className={styles.newBadge}>Coming</span>}
          <p className={styles.cardMeta}>
            {formatSlot(booking.slotStart)}
            {booking.guestName ? ` · ${booking.guestName}` : ""}
            {booking.customerPhone ? ` · ${booking.customerPhone}` : ""}
            {booking.assignedStaffName
              ? ` · ${booking.assignedStaffName}`
              : booking.preferredStaffName
                ? ` · Pref: ${booking.preferredStaffName}`
                : ""}
          </p>
        </div>
        <span className={`${styles.statusBadge} ${statusClass(booking.status)}`}>
          {booking.status === "EXPIRED" && booking.visitCame === false ? "Did not come" : (STATUS_LABEL[booking.status] ?? booking.status)}
        </span>
      </button>
      <VisitFeedback feedback={booking.feedback} phone={booking.customerPhone} customerName={booking.guestName} />

      {open && (
        <dl className={styles.detail}>
          <div className={styles.detailItem}>
            <dt>Reference</dt>
            <dd>{booking.id.slice(0, 8)}</dd>
          </div>
          <div className={styles.detailItem}>
            <dt>Duration</dt>
            <dd>{booking.serviceDurationMinutes} min</dd>
          </div>
          <div className={styles.detailItem}>
            <dt>Price</dt>
            <dd>
              {booking.currency ?? ""} {booking.servicePrice}
            </dd>
          </div>
          {booking.prepaymentRequiredAmount !== null && (
            <div className={styles.detailItem}>
              <dt>Prepayment required</dt>
              <dd>
                {booking.currency ?? ""} {booking.prepaymentRequiredAmount}
              </dd>
            </div>
          )}
          {booking.selectedStyleName && (
            <div className={styles.detailItem}>
              <dt>Style</dt>
              <dd>{booking.selectedStyleName}</dd>
            </div>
          )}
          {booking.styleLookId && (
            <div className={styles.detailItem}>
              <dt>Wanted look</dt>
              <dd>
                <SalonLookThumb salonId={booking.salonId} lookId={booking.styleLookId} />
              </dd>
            </div>
          )}
          <div className={styles.detailItem}>
            <dt>Source</dt>
            <dd>{SOURCE_LABEL[booking.source] ?? booking.source}</dd>
          </div>
          {booking.customerEmail && (
            <div className={styles.detailItem}>
              <dt>Customer email</dt>
              <dd>{booking.customerEmail}</dd>
            </div>
          )}
          <div className={styles.detailItem}>
            <dt>Booked on</dt>
            <dd>{formatSlot(booking.createdAt)}</dd>
          </div>
          {booking.cancelledAt && (
            <div className={styles.detailItem}>
              <dt>Cancelled</dt>
              <dd>{formatSlot(booking.cancelledAt)}</dd>
            </div>
          )}
          {booking.cancellationChargeAmount !== null && (
            <div className={styles.detailItem}>
              <dt>Cancellation charge</dt>
              <dd>
                {booking.currency ?? ""} {booking.cancellationChargeAmount}
              </dd>
            </div>
          )}
        </dl>
      )}
      {open && <ShopBookingActions booking={booking} onOutcome={onOutcome} />}
    </div>
  );
}

/**
 * Owner-only salon bookings view: filtered/paginated list over the same dashboard-bookings API the
 * mobile Owner app uses, plus realtime "new booking" / "booking cancelled" notifications over the
 * same /realtime socket the live queue view already uses. booking.created/booking.cancelled carry
 * ids only (see realtime.gateway.ts) — this always refetches the current list and, for a new
 * booking, fetches that one booking's own detail for the popup rather than trusting anything from
 * the socket payload itself.
 */
export function OwnerBookingsView({ salonId }: { salonId: string }) {
  const { user } = useAuth();
  // A period opened by the Assistant ("pichhle mahine ki bookings"): /bookings?from=&to=&period=&filter=
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const range = bookingRangeFromQuery(params);
  const rangeKey = range ? `${range.from}|${range.to}|${range.filter}` : "";
  const [filter, setFilter] = useState<OwnerBookingFilter>(range?.filter ?? "today");
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const [items, setItems] = useState<OwnerBookingDetailDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newIds, setNewIds] = useState<string[]>([]);
  const [newNotice, setNewNotice] = useState<OwnerBookingDetailDto | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  // What the shop's own cancel / reschedule told the customer; kept here because the list reload remounts the cards.
  const [shopOutcome, setShopOutcome] = useState<string | null>(null);
  // Shared with every other voice consumer (see lib/voice-preference.ts) rather than a private copy.
  const alertsEnabled = useVoiceEnabled();

  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const audioContextRef = useRef<AudioContext | null>(null);
  const alertsEnabledRef = useRef(alertsEnabled);
  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);
  const filterRef = useRef(filter);
  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);
  // Set on the profile page — this dashboard speaks in whichever owner/staff member is watching
  // it right now, same pattern as DashboardQueueView's own preferredLanguageRef.
  const preferredLanguageRef = useRef(user?.preferredLanguage);
  useEffect(() => {
    preferredLanguageRef.current = user?.preferredLanguage;
  }, [user?.preferredLanguage]);
  // Voice announcements must speak this salon's own local date/time, never the browser's —
  // fetched once per salon rather than per announcement (matches apps/mobile's OwnerBookingsScreen).
  const salonTimeZoneRef = useRef<string | null>(null);
  useEffect(() => {
    salonTimeZoneRef.current = null;
    apiFetch<SalonTimezoneResultDto>(
      `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.timezone}`,
    )
      .then((result) => {
        salonTimeZoneRef.current = result.timezone ?? null;
      })
      .catch(() => {
        /* voice announcement degrades to no date/time below rather than blocking on this */
      });
  }, [salonId]);

  const playChime = useCallback(() => {
    const context = audioContextRef.current;
    if (!context || context.state !== "running") return;
    const now = context.currentTime;
    // A distinct two-tone rising chime (523/784 Hz — a perfect fifth) so a booking alert doesn't
    // sound identical to the live-queue "new arrival" chime (660/880 Hz).
    [523, 784].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0.0001, now + index * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.16, now + index * 0.15 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.15 + 0.16);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now + index * 0.15);
      oscillator.stop(now + index * 0.15 + 0.18);
    });
  }, []);

  const speak = useCallback((text: string) => {
    speakOwnerVoice(text, preferredLanguageRef.current);
  }, []);

  // A real bidirectional toggle, not a one-way "enable" — the button previously stayed
  // `disabled` once ON, which made a fully-working control look stuck/broken (Issue #13 Mission
  // C). Turning OFF suspends the AudioContext rather than closing it, so turning back ON later in
  // the same page load can resume it without needing a fresh user gesture from scratch.
  async function toggleAlerts() {
    if (alertsEnabledRef.current) {
      alertsEnabledRef.current = false;
      setSharedVoiceEnabled(false);
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      void audioContextRef.current?.suspend();
      return;
    }
    try {
      const AudioContextClass = window.AudioContext;
      const context = audioContextRef.current ?? new AudioContextClass();
      audioContextRef.current = context;
      if (context.state === "suspended") await context.resume();
      alertsEnabledRef.current = true;
      setSharedVoiceEnabled(true);
      playChime();
    } catch {
      // AudioContext unavailable — alerts still work as silent toasts/badges.
      alertsEnabledRef.current = true;
      setSharedVoiceEnabled(true);
    }
  }

  const loadPage = useCallback(
    (targetFilter: OwnerBookingFilter, cursor: string | undefined, append: boolean) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }
      const query = new URLSearchParams({ filter: targetFilter, limit: String(PAGE_SIZE) });
      if (cursor) query.set("cursor", cursor);
      const r = rangeRef.current;
      if (r) {
        query.set("from", r.from);
        query.set("to", r.to);
      }
      return apiFetch<PaginatedResult<OwnerBookingDetailDto>>(`${bookingsPath(salonId)}?${query}`)
        .then((result) => {
          setItems((prev) => (append ? [...prev, ...result.items] : result.items));
          setNextCursor(result.nextCursor);
        })
        .catch((err: unknown) => {
          setError(err instanceof ApiError ? err.message : "Could not load bookings.");
        })
        .finally(() => {
          setLoading(false);
          setLoadingMore(false);
        });
    },
    [salonId],
  );

  // A booking changed through the Assistant reloads the current filter from the server.
  useAssistantRefresh("bookings", () => {
    void loadPage(filterRef.current, undefined, false);
  });

  useEffect(() => {
    // Deferred a tick so this effect body never calls setState synchronously — same pattern as
    // DashboardQueueView's own initial-load effect.
    void Promise.resolve().then(() => loadPage(filter, undefined, false));
  }, [filter, loadPage, rangeKey]);

  // The Assistant opening another period (or the same page with a new filter) switches the list.
  useEffect(() => {
    if (range?.filter) void Promise.resolve().then(() => setFilter(range.filter));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey]);

  useEffect(() => {
    const socket = getRealtimeSocket();
    joinSalonRoom(salonId);

    function onCreated(payload: { salonId: string; bookingId: string }) {
      if (payload.salonId !== salonId) return;
      // Always refresh the current list so counts/rows stay authoritative...
      void loadPage(filterRef.current, undefined, false);
      // ...but the alert (popup/badge/chime/voice) fires at most once per booking id, regardless
      // of how many times the event is delivered (reconnects, duplicate emits).
      if (notifiedIdsRef.current.has(payload.bookingId)) return;
      notifiedIdsRef.current.add(payload.bookingId);
      setNewIds((current) => [...current, payload.bookingId]);
      apiFetch<OwnerBookingDetailDto>(`${bookingsPath(salonId)}/${payload.bookingId}`)
        .then((detail) => {
          setNewNotice(detail);
          // The shell-wide OwnerLiveAlerts may already have announced this booking.
          if (alertsEnabledRef.current && claimOwnerAlert("booking.created", payload.bookingId)) {
            playChime();
            // Real assigned barber wins over the customer's soft preference; at booking.created
            // neither can be stale yet (assignment only happens later, at queue check-in). Never
            // invented when both are null — the announcement itself says so instead.
            const barberName = detail.assignedStaffName ?? detail.preferredStaffName ?? null;
            const timeZone = salonTimeZoneRef.current;
            const { date, time } =
              detail.slotStart && timeZone
                ? formatVoiceDateTime(detail.slotStart, timeZone)
                : { date: null, time: null };
            speak(
              ownerVoiceAnnouncements(preferredLanguageRef.current).newBookingReceived(
                detail.serviceName ?? null,
                barberName,
                detail.salonName ?? null,
                date,
                time,
              ),
            );
          }
        })
        .catch(() => {
          /* the toast just won't have rich details — the list refetch above still shows it */
        });
    }

    function onCancelled(payload: { salonId: string; bookingId: string }) {
      if (payload.salonId !== salonId) return;
      void loadPage(filterRef.current, undefined, false);
      setCancelNotice(payload.bookingId);
      if (alertsEnabledRef.current) speak(ownerVoiceAnnouncements(preferredLanguageRef.current).bookingCancelled());
    }

    // A NO_SHOW booking corrected to COMPLETED, a past visit answered, or a customer who said "I'm
    // coming" — nothing to announce, just refresh the list so the row reflects backend truth.
    function onCorrected(payload: { salonId: string; bookingId: string }) {
      if (payload.salonId !== salonId) return;
      void loadPage(filterRef.current, undefined, false);
    }

    socket.on("booking.created", onCreated);
    socket.on("booking.cancelled", onCancelled);
    socket.on("booking.corrected", onCorrected);
    socket.on("booking.coming", onCorrected);
    // Phase 15: resync the list once the socket reconnects — a dropped connection may have
    // missed a booking.created/cancelled event entirely, and there's no server-side replay.
    const unsubscribeReconnect = onReconnect(() => void loadPage(filterRef.current, undefined, false));
    return () => {
      socket.off("booking.created", onCreated);
      socket.off("booking.cancelled", onCancelled);
      socket.off("booking.corrected", onCorrected);
      socket.off("booking.coming", onCorrected);
      unsubscribeReconnect();
    };
  }, [salonId, loadPage, playChime, speak]);

  return (
    <div>
      <div className={styles.tools}>
        <p>Realtime updates are on.</p>
        <Button
          type="button"
          variant={alertsEnabled ? "primary" : "outline"}
          onClick={() => void toggleAlerts()}
          aria-pressed={alertsEnabled}
        >
          {alertsEnabled ? "Booking alerts: Sound ON" : "Booking alerts: Sound OFF"}
        </Button>
      </div>

      <div className={styles.liveAnnouncer} aria-live="polite" aria-atomic="true">
        {newNotice && (
          <div className={styles.newBookingBanner}>
            <div>
              <strong>New booking received</strong>
              <span>
                {newNotice.serviceName} · {formatSlot(newNotice.slotStart)}
                {newNotice.customerPhone ? ` · ${newNotice.customerPhone}` : ""}
              </span>
            </div>
            <Button type="button" variant="outline" onClick={() => setNewNotice(null)}>
              Dismiss
            </Button>
          </div>
        )}
        {shopOutcome && (
          <div className={styles.newBookingBanner} role="status">
            <div>
              <strong>{shopOutcome}</strong>
            </div>
            <Button type="button" variant="outline" onClick={() => setShopOutcome(null)}>
              Dismiss
            </Button>
          </div>
        )}
        {cancelNotice && (
          <div className={`${styles.newBookingBanner} ${styles.cancelBanner}`}>
            <div>
              <strong>Booking cancelled</strong>
            </div>
            <Button type="button" variant="outline" onClick={() => setCancelNotice(null)}>
              Dismiss
            </Button>
          </div>
        )}
      </div>

      <VisitChecks salonId={salonId} />

      {range && (
        <p className={styles.filterRow} role="status">
          <span className={`${styles.filterChip} ${styles.filterChipActive}`}>Showing {range.label}</span>
          <button type="button" className={styles.filterChip} onClick={() => router.replace(pathname)}>
            Clear period
          </button>
        </p>
      )}
      <div className={styles.filterRow}>
        {OWNER_BOOKING_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={`${styles.filterChip} ${filter === f ? styles.filterChipActive : ""}`}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {FILTER_LABEL[f]}
          </button>
        ))}
      </div>

      {/* Standalone Live Queue customers live in queue_entries, not bookings: show them here
          as a separate source rather than silently hiding them from Completed and All / History. */}
      {filter !== "upcoming" && <OwnerQueueVisits salonId={salonId} filter={filter} />}
      <section aria-label="Appointments" className={styles.recordSection}>
        <h2 className={styles.recordHeading}>Appointments</h2>
        <p className={styles.recordDescription}>Online and in-shop appointments, including those checked in through the Live Queue.</p>
      {error && <p className={styles.errorText}>{error}</p>}
      {loading ? (
        <p>Loading…</p>
      ) : items.length === 0 ? (
        <p className={styles.emptyState}>No bookings in this view yet.</p>
      ) : (
        <div className={styles.list}>
          {items.map((booking) => (
            <BookingCard
              key={booking.id}
              booking={booking}
              isNew={newIds.includes(booking.id)}
              onOutcome={(message) => {
                setShopOutcome(message);
                void loadPage(filter, undefined, false);
              }}
            />
          ))}
        </div>
      )}

      {nextCursor && (
        <div className={styles.loadMoreRow}>
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadPage(filter, nextCursor, true)}
            disabled={loadingMore}
          >
            {loadingMore ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}
      </section>
    </div>
  );
}
